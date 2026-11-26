// SPDX-License-Identifier: MIT
/**
 * The motion gate of the template validator (docs/spec/motion/checker.md, Wiring): the
 * motion checker over the templates of the video categories. A fail blocks; warnings are
 * notes. motion-baseline.json lists video templates with a hash of their motion and the fails
 * they had when listed: unchanged, a template is not checked again; changed, it may keep the
 * fails it is listed with and no other.
 *
 *   node scripts/motion-gate.mjs [<id|file.json>…]   # check (all video templates, or these)
 *   node scripts/motion-gate.mjs --rebaseline        # record what passes now (never a new fail)
 *   node scripts/motion-gate.mjs --rebaseline --record <check>   # a new check: unchanged templates keep its fails
 */
import '../tools/lib/ts-imports.mjs'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { libraryPieces } from './library-pieces.mjs'
import { VIDEO_CATEGORIES } from './validate-core.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const BASELINE_FILE = join(here, 'motion-baseline.json')
const CATALOG = join(here, '..', '..', 'music-library', 'library', 'catalog.json')
const LIBRARY = join(here, '..', 'assets', 'library.json')
/** a template picture's long side in px (IMAGES.md: the library's pictures) */
const PICTURE_SIDE = 1536

const { motionCheck } = await import('../../artboard/src/video/motion-check.ts')
const { tempoLookup } = await import('../../artboard/src/video/beats.ts')

/** @param {{ category?: string }} t */
export const isVideoTemplate = (t) => VIDEO_CATEGORIES.includes(t.category ?? '')

/**
 * What the checker reads of a template, hashed: a change elsewhere (tags, names) keeps it.
 * @param {{ width: number, height: number, pages: unknown[], audio?: unknown[] }} t
 */
export const motionHash = (t) =>
  createHash('sha256')
    .update(JSON.stringify({ w: t.width, h: t.height, pages: t.pages, audio: t.audio ?? [] }))
    .digest('hex')
    .slice(0, 16)

/** @returns {{ version: 1, templates: Record<string, { hash: string, fails: string[] }> }} */
export function readBaseline(file = BASELINE_FILE) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { version: 1, templates: {} }
}

let options
/** the checker's options: the library pieces' tempos and the template pictures' sizes */
function checkOptions() {
  if (options) return options
  const pieces = libraryPieces(CATALOG)
  /** @type {Record<string, { aspect?: number }>} */
  const pictures = existsSync(LIBRARY) ? JSON.parse(readFileSync(LIBRARY, 'utf8')).pictures : {}
  options = {
    tempo: tempoLookup(pieces),
    /** @param {string} src */
    pictureSize: (src) => {
      if (!src.startsWith('asset:')) return undefined
      const aspect = pictures[src.slice(6)]?.aspect ?? 1.5
      return aspect >= 1
        ? { width: PICTURE_SIDE, height: Math.round(PICTURE_SIDE / aspect) }
        : { width: Math.round(PICTURE_SIDE * aspect), height: PICTURE_SIDE }
    },
  }
  return options
}

const where = (/** @type {{ scene?: number, time?: number, ids?: string[] }} */ f) =>
  [
    f.scene !== undefined ? `scene ${f.scene}` : '',
    f.time !== undefined ? `${(f.time / 1000).toFixed(2)} s` : '',
    f.ids?.length ? f.ids.join(', ') : '',
  ]
    .filter(Boolean)
    .join(', ')

/**
 * The gate over parsed templates (the video ones among them).
 * @param {any[]} templates
 * @param {ReturnType<typeof readBaseline>} baseline
 * @returns {{ errors: string[], notes: string[], checked: number, skipped: number }}
 */
export function motionGate(templates, baseline = readBaseline()) {
  const errors = []
  const notes = []
  let checked = 0
  let skipped = 0
  for (const t of templates) {
    if (!isVideoTemplate(t)) continue
    const listed = baseline.templates[t.id]
    if (listed && listed.hash === motionHash(t)) {
      skipped++
      continue
    }
    checked++
    const allowed = new Set(listed?.fails ?? [])
    for (const f of motionCheck(t, checkOptions()).findings) {
      const line = `${t.id}.json: motion ${f.check} (${where(f)}): ${f.message}`
      if (f.level === 'fail' && !allowed.has(f.check))
        errors.push(`${line}${f.fix ? `; fix: ${f.fix}` : ''}`)
      else notes.push(f.level === 'fail' ? `${line} [baseline]` : line)
    }
  }
  return { errors, notes, checked, skipped }
}

/**
 * The baseline rewritten: every video template with its hash and the fails it has now, so
 * an unchanged one is not checked again; a listed template keeps only the fails it still
 * has, and one not listed joins only when it passes (a fail is never taken into it). The
 * checks in `record` (a check added after the baseline) are taken in for templates whose
 * motion is unchanged since they were listed: their recorded state, never a change's.
 * @param {any[]} templates
 * @param {ReturnType<typeof readBaseline>} baseline
 * @param {{ record?: string[] }} [opts]
 */
export function rebaseline(templates, baseline = readBaseline(), opts = {}) {
  /** @type {Record<string, { hash: string, fails: string[] }>} */
  const out = {}
  for (const t of templates) {
    if (!isVideoTemplate(t)) continue
    const listed = baseline.templates[t.id]
    const fails = [
      ...new Set(
        motionCheck(t, checkOptions())
          .findings.filter((f) => f.level === 'fail')
          .map((f) => f.check),
      ),
    ].sort()
    const hash = motionHash(t)
    const recorded = listed && listed.hash === hash ? (opts.record ?? []) : []
    if (fails.every((f) => listed?.fails.includes(f) || recorded.includes(f)))
      out[t.id] = { hash, fails }
  }
  const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)))
  return { version: 1, templates: sorted }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(here, '..', 'templates')
  const args = process.argv.slice(2)
  const r = args.indexOf('--record')
  const record = r >= 0 ? args.splice(r, 2).slice(1) : []
  const ids = args
    .filter((a) => !a.startsWith('--'))
    .map((a) =>
      a
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.json$/, ''),
    )
  const templates = readdirSync(dir)
    .filter((f) => f.endsWith('.json') && (!ids.length || ids.includes(f.slice(0, -5))))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
  if (args.includes('--rebaseline')) {
    const next = rebaseline(templates, readBaseline(), { record })
    writeFileSync(BASELINE_FILE, `${JSON.stringify(next, null, 1)}\n`)
    const failing = Object.values(next.templates).filter((e) => e.fails.length).length
    console.log(
      `motion baseline: ${Object.keys(next.templates).length} template(s), ${failing} with fails`,
    )
  } else {
    const { errors, notes, checked, skipped } = motionGate(templates)
    for (const n of notes) console.warn(`  ${n}`)
    for (const e of errors) console.error(`  - ${e}`)
    console.log(
      `motion: ${checked} checked, ${skipped} unchanged in the baseline, ${errors.length} fail(s)`,
    )
    if (errors.length) process.exit(1)
  }
}
