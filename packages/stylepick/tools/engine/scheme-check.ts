// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/engine/scheme-check.ts [--limit N] [--show N] — light and dark for every website
 * and mobile-app template (docs/spec/stylepick.md 5.10): each template's scheme worked out
 * from its own colours and the text contrast check in both schemes. Writes
 * packages/templates/reports/color-scheme-check.json and prints the counts; changes no
 * template.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createDocument, type Template } from '@gladoffice/artboard/model'
import { schemeContrast, schemeOf, type ContrastFailure } from '../../src/engine/dark'
import { ROOT } from '../lib/data'

const TEMPLATES = join(ROOT, '../templates/templates')
const REPORT = join(ROOT, '../templates/reports/color-scheme-check.json')
const CATEGORIES = new Set(['website', 'mobile-app'])

const arg = (name: string) => {
  const i = process.argv.indexOf(name)
  return i > 0 ? Number(process.argv[i + 1]) : undefined
}
const limit = arg('--limit') ?? Infinity
const show = arg('--show') ?? 0

interface Entry {
  id: string
  category: string
  shown: 'light' | 'dark'
  scheme: { light: Record<string, string>; dark: Record<string, string> }
  failures: { light: Omit<ContrastFailure, 'set'>[]; dark: Omit<ContrastFailure, 'set'>[] }
}

const entries: Entry[] = []
const files = readdirSync(TEMPLATES)
  .filter((f) => f.endsWith('.json'))
  .sort()
for (const f of files) {
  if (entries.length >= limit) break
  const t = JSON.parse(readFileSync(join(TEMPLATES, f), 'utf8')) as Template
  if (!CATEGORIES.has(t.category)) continue
  // the template's own element ids, so the report names them
  const doc = {
    ...createDocument({ name: t.name, width: t.width, height: t.height }),
    pages: t.pages,
    kind: t.category === 'website' ? ('site' as const) : ('app' as const),
  }
  const scheme = schemeOf(doc)
  const failures = schemeContrast(doc, scheme)
  const of = (set: 'light' | 'dark') =>
    failures.filter((x) => x.set === set).map(({ set: _set, ...rest }) => rest)
  entries.push({
    id: t.id,
    category: t.category,
    shown: scheme.shown ?? 'light',
    scheme: { light: scheme.light, dark: scheme.dark },
    failures: { light: of('light'), dark: of('dark') },
  })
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
