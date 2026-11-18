// SPDX-License-Identifier: Apache-2.0
/**
 * The gates of Dot's template packages, run with the repository's own tools on files
 * outside the catalogue (packages/templates/IMPORT.md, Package T): the validator in strict
 * mode (its notes count as problems, as the package's `validate.mjs --strict` counts
 * them), the audit, and the design critic as the template scan runs it.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  loadCatalog,
  validateTemplate,
} from '../../../packages/templates/scripts/validate-core.mjs'
import {
  auditFonts,
  auditNames,
  auditTemplate,
} from '../../../packages/templates/tools/audit-core.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const REPO = resolve(here, '..', '..', '..')
export const PKG = join(REPO, 'packages', 'templates')
export const TEMPLATES = join(PKG, 'templates')

/**
 * The critic's kinds that block a delivery when they are warnings (errors always block):
 * the package's gate (TASK.md 5.3 and 7.1).
 */
const BLOCKING = new Set([
  'crossing',
  'overlap',
  'overflow',
  'off-page',
  'leftover',
  'small-text',
  'orphan',
  'contrast',
  'fonts',
  'colors',
  'stretched',
  'upscaled',
  'misaligned',
  'text-on-picture',
  'hollow-box',
])
/** what Dot may accept with a reason (TASK.md 5.3): at most this many, of these kinds */
const ACCEPTABLE = { kinds: new Set(['overlap']), max: 3 }

/** The repository's catalogue: validator rules, fonts for the audit, the templates' names. */
export function loadRepo() {
  const catalog = loadCatalog()
  const hosted = join(REPO, 'packages', 'fonts', 'hosted')
  const { families } = JSON.parse(readFileSync(join(hosted, 'manifest.json'), 'utf8'))
  const facesOf = (slug) => {
    try {
      return JSON.parse(readFileSync(join(hosted, slug, 'faces.json'), 'utf8')).faces ?? []
    } catch {
      return []
    }
  }
  const templates = new Map()
  for (const f of readdirSync(TEMPLATES).filter((f) => f.endsWith('.json'))) {
    const t = JSON.parse(readFileSync(join(TEMPLATES, f), 'utf8'))
    templates.set(f.slice(0, -5), { name: t.name, id: t.id })
  }
  return { catalog, fonts: auditFonts(families, facesOf), templates }
}

/**
 * The validator's problems for a template outside the catalogue, strict: its notes too.
 * `created` and `colorScheme` are not asked for here (the import writes them).
 * `extraAssets` are the delivery's placeholders: `{ manifest: { name: record }, files: Map }`.
 */
export function validateOne(t, catalog, extraAssets) {
  const cat = extraAssets
    ? {
        ...catalog,
        ASSETS: {
          ...catalog.ASSETS,
          manifest: { ...catalog.ASSETS.manifest, ...extraAssets.manifest },
          files: new Map([...catalog.ASSETS.files, ...extraAssets.files]),
        },
      }
    : catalog
  const own = []
  const errors = validateTemplate(t, `${t.id}.json`, cat, own).filter(
    (msg) =>
      !(t.created === undefined && /^created required/.test(msg)) &&
      !(t.colorScheme === undefined && /^colorScheme missing/.test(msg)),
  )
  return [...errors, ...own.map((n) => `(note, strict) ${n}`)]
}

/**
 * The audit's warnings for `t`, its name checked against the catalogue's (`templates`,
 * from loadRepo) less `replacing` (the id a redo replaces) plus `others` (the batch).
 */
export function auditOne(t, { fonts, templates }, { others = [], replacing } = {}) {
  const list = [...templates.values()].filter(
    (x) => x.id !== replacing && !others.some((o) => o.id === x.id),
  )
  const names = auditNames([...list, ...others])
  return auditTemplate(t, { fonts, names }).map((w) => `${w.rule} ${w.where} ${w.detail}`)
}

/** The critic's findings for template files: `{ key: issues[] | { failed } }` (a Bun child). */
export function critique(files) {
  if (!files.length) return {}
  const res = spawnSync('bun', [join(here, 'critic.ts')], {
    input: JSON.stringify(files),
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    cwd: REPO,
  })
  if (res.status !== 0)
    throw new Error(`the critic failed (exit ${res.status}): ${res.stderr.slice(-2000)}`)
  return JSON.parse(res.stdout)
}

/** Library candidates for slot queries (`slotQuery`): `{ key: hits[] }` (a Bun child). */
export function searchSlots(queries) {
  if (!queries.length) return {}
  const res = spawnSync('bun', [join(here, 'pictures.ts')], {
    input: JSON.stringify(queries),
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    cwd: REPO,
  })
  if (res.status !== 0)
    throw new Error(`the picture search failed (exit ${res.status}): ${res.stderr.slice(-2000)}`)
  return JSON.parse(res.stdout)
}

/**
 * The findings that block, less those Dot accepted in its check record (`accepted`:
 * `{ check, page (1-based), ids }`), at most ACCEPTABLE.max and only of ACCEPTABLE.kinds.
 */
export function blocking(issues, accepted = []) {
  if (!Array.isArray(issues))
    return { blocking: [`the critic failed: ${issues?.failed}`], accepted: [] }
  const loud = issues.filter(
    (i) => i.severity === 'error' || (i.severity === 'warn' && BLOCKING.has(i.check)),
  )
  const ok = []
  const left = []
  for (const i of loud) {
    const match = accepted.find(
      (a) =>
        a.check === i.check &&
        a.page === (i.page ?? 0) + 1 &&
        (a.ids ?? []).join() === (i.ids ?? []).join(),
    )
    if (match && ACCEPTABLE.kinds.has(i.check) && ok.length < ACCEPTABLE.max)
      ok.push({ finding: describe(i), why: match.why })
    else left.push(describe(i))
  }
  return { blocking: left, accepted: ok }
}

const describe = (i) =>
  `p${(i.page ?? 0) + 1} ${i.check} (${i.severity}) ${(i.ids ?? []).join(', ')}: ${i.message}`
