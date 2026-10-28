// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/engine/scheme-check.ts [--limit N] [--show N] — light and dark for every website
 * and mobile-app template (docs/spec/stylepick.md 5.10): each template's scheme worked out
 * from its own colours and the text contrast check in both schemes. Writes
 * packages/templates/reports/color-scheme-check.json and prints the counts; changes no
 * template.
 *
 * bun tools/engine/scheme-check.ts <id…> — the same check for the named templates only: per
 * template pass or fail, its scheme, and each failing text with its element role, its
 * designed colour and the scheme roles that colour is, and its backdrop. Writes no report;
 * exits 1 when any named template fails.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  backdropOf,
  createDocument,
  placedElements,
  type ArtboardDocument,
  type ColorScheme,
  type Template,
} from '@gladoffice/artboard/model'
import { schemeContrast, schemeOf, type ContrastFailure } from '../../src/engine/dark'
import { ROOT } from '../lib/data'

const TEMPLATES = join(ROOT, '../templates/templates')
const REPORT = join(ROOT, '../templates/reports/color-scheme-check.json')
const CATEGORIES = new Set(['website', 'mobile-app'])

const argv = process.argv.slice(2)
const arg = (name: string) => {
  const i = argv.indexOf(name)
  return i >= 0 ? Number(argv[i + 1]) : undefined
}
const limit = arg('--limit') ?? Infinity
const show = arg('--show') ?? 0
const ids = argv.filter(
  (a, i) => !a.startsWith('--') && !['--limit', '--show'].includes(argv[i - 1] ?? ''),
)

interface Entry {
  id: string
  category: string
  shown: 'light' | 'dark'
  scheme: { light: Record<string, string>; dark: Record<string, string> }
  failures: { light: Omit<ContrastFailure, 'set'>[]; dark: Omit<ContrastFailure, 'set'>[] }
}

function documentOf(t: Template): ArtboardDocument {
  // the template's own element ids, so the report names them
  return {
    ...createDocument({ name: t.name, width: t.width, height: t.height }),
    pages: t.pages,
    kind: t.category === 'website' ? ('site' as const) : ('app' as const),
  }
}

function check(t: Template): { entry: Entry; doc: ArtboardDocument; scheme: ColorScheme } {
  const doc = documentOf(t)
  const scheme = schemeOf(doc)
  const failures = schemeContrast(doc, scheme)
  const of = (set: 'light' | 'dark') =>
    failures.filter((x) => x.set === set).map(({ set: _set, ...rest }) => rest)
  const entry: Entry = {
    id: t.id,
    category: t.category,
    shown: scheme.shown ?? 'light',
    scheme: { light: scheme.light, dark: scheme.dark },
    failures: { light: of('light'), dark: of('dark') },
  }
  return { entry, doc, scheme }
}

const read = (id: string) =>
  JSON.parse(readFileSync(join(TEMPLATES, `${id.replace(/\.json$/, '')}.json`), 'utf8')) as Template

if (ids.length) {
  let failed = 0
  for (const id of ids) {
    const { entry, doc, scheme } = check(read(id.split('/').pop()!))
    const shownRoles = entry.shown === 'dark' ? scheme.dark : scheme.light
    /** the shown set's roles a designed colour is */
    const rolesOfColour = (c: string | undefined) => {
      const hex = c?.toLowerCase().slice(0, 7)
      return Object.entries(shownRoles)
        .filter(([, v]) => v === hex)
        .map(([r]) => r)
    }
    const detail = (f: Omit<ContrastFailure, 'set'>) => {
      const all = placedElements(doc.pages[f.page]!.elements)
      const i = all.findIndex((p) => p.el.id === f.id)
      const el = all[i]?.el
      const b = i >= 0 ? backdropOf(all, i) : null
      const runs =
        el?.type === 'text'
          ? [...new Set((el.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.color)))].filter(
              Boolean,
            )
          : []
      return {
        ...f,
        role: el?.role ?? null,
        designedColour: el?.type === 'text' ? el.color : undefined,
        designedColourRoles: el?.type === 'text' ? rolesOfColour(el.color) : [],
        ...(runs.length ? { runColours: runs } : {}),
        backdropElement: b
          ? {
              id: b.id,
              deco: b.deco ?? null,
              fill: b.type === 'shape' ? b.fill : undefined,
              fillRoles: b.type === 'shape' && typeof b.fill === 'string' ? rolesOfColour(b.fill) : [],
            }
          : 'page background',
      }
    }
    const pass = !entry.failures.light.length && !entry.failures.dark.length
    if (!pass) failed++
    console.log(
      JSON.stringify(
        {
          id: entry.id,
          pass,
          shown: entry.shown,
          scheme: entry.scheme,
          failures: {
            light: entry.failures.light.map(detail),
            dark: entry.failures.dark.map(detail),
          },
        },
        null,
        1,
      ),
    )
  }
  console.log(`${ids.length - failed} pass, ${failed} fail`)
  process.exit(failed ? 1 : 0)
}

const entries: Entry[] = []
const files = readdirSync(TEMPLATES)
  .filter((f) => f.endsWith('.json'))
  .sort()
for (const f of files) {
  if (entries.length >= limit) break
  const t = JSON.parse(readFileSync(join(TEMPLATES, f), 'utf8')) as Template
  if (!CATEGORIES.has(t.category)) continue
  entries.push(check(t).entry)
}

const count = (pick: (e: Entry) => boolean) => entries.filter(pick).length
const texts = (set: 'light' | 'dark') => entries.reduce((n, e) => n + e.failures[set].length, 0)
const summary = {
  date: new Date().toISOString().slice(0, 10),
  templates: entries.length,
  websites: count((e) => e.category === 'website'),
  apps: count((e) => e.category === 'mobile-app'),
  designedDark: count((e) => e.shown === 'dark'),
  passBoth: count((e) => !e.failures.light.length && !e.failures.dark.length),
  failLight: count((e) => e.failures.light.length > 0),
  failDark: count((e) => e.failures.dark.length > 0),
  failDarkOnly: count((e) => !e.failures.light.length && e.failures.dark.length > 0),
  failingTextsLight: texts('light'),
  failingTextsDark: texts('dark'),
}
// one failing template per line, so the file diffs and greps well
const failing = entries.filter((e) => e.failures.light.length || e.failures.dark.length)
writeFileSync(
  REPORT,
  `{"summary":${JSON.stringify(summary)},\n"templates":[\n${failing.map((e) => JSON.stringify(e)).join(',\n')}\n]}\n`,
)
console.log(JSON.stringify(summary, null, 2))
for (const e of entries.filter((e) => e.failures.dark.length).slice(0, show))
  console.log(e.id, JSON.stringify(e.scheme), JSON.stringify(e.failures.dark.slice(0, 4)))
