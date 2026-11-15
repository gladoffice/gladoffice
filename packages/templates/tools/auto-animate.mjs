#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Give templates entrance animations, page transitions and (videos) page times with the
 * editor's choreographer (AUTHORING.md, Auto-animate; docs/spec/editors.md, Auto-animate).
 *
 *   node tools/auto-animate.mjs <id…> [--all-video] [--presentations] [--category <a,b>]
 *     [--share <0–1>] [--exclude <list.json>] [--dry-run]
 *
 * --all-video      every video, mobile-video and social-story template
 * --presentations  every presentation
 * --category       every template of these categories
 * --share          a share of the templates asked for, the same every run (prefers pictures
 *                  and several sections; drawn before --exclude and skips)
 * --exclude        a JSON list of ids, or of objects with `template` or `id`, left alone
 * --dry-run        report, write nothing
 *
 * A template with element animations is skipped (they are hand-made). Print-first
 * templates get none; a page transition or time they have is taken away. The text is
 * edited in place in the file's own format, and every changed template is validated.
 *
 * Auto-animate v3, still behind `--v2` (docs/spec/motion.md, 7.10 and 7.11; AUTHORING.md,
 * Auto-animate):
 *
 *   node tools/auto-animate.mjs --v2 [<id…>] [--all] [--category <a,b>] [--family <id>]
 *     [--exclude <list.json>] [--dry-run] [--report <file.md>]
 *
 * --v2             the family choreographer; replans what v1, v2 and v3 wrote, skips hand-made motion
 * --all            every template (the gates decide which animate)
 * --family         only the templates of this motion family (re-run as its effects land)
 * --report         also write the dry-run report: per family and category, the effects
 *                  chosen now (with fallbacks) and later (when every id exists)
 */
import './lib/ts-imports.mjs'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const { pickShare, planTemplate, writePlan } = await import('./auto-animate-core.mjs')
if (process.argv.includes('--v2')) {
  await import('./auto-animate-v2.mjs')
  process.exit(process.exitCode ?? 0)
}
const { loadCatalog, validateTemplate } = await import('../scripts/validate-core.mjs')
const ROOT = join(import.meta.dirname, '..')
const DIR = join(ROOT, 'templates')

const args = process.argv.slice(2)
const flag = (k) => {
  const i = args.indexOf(k)
  return i >= 0 && !!args.splice(i, 1)
}
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const dry = flag('--dry-run')
const allVideo = flag('--all-video')
const presentations = flag('--presentations')
const categoryArg = opt('--category')
const shareArg = opt('--share')
const excludeArg = opt('--exclude')
const share = shareArg === undefined ? 1 : Number(shareArg)
if (!(share > 0 && share <= 1)) {
  console.error('--share takes a number above 0 and at most 1')
  process.exit(2)
}
const categories = new Set([
  ...(allVideo ? ['video', 'mobile-video', 'social-story'] : []),
  ...(presentations ? ['presentation'] : []),
  ...(categoryArg ? categoryArg.split(',').map((c) => c.trim()) : []),
])
const ids = args.map((a) => /** @type {string} */ (a.split(/[\\/]/).pop()).replace(/\.json$/, ''))
if (!ids.length && !categories.size) {
  console.error(
    'usage: node tools/auto-animate.mjs <id…> [--all-video] [--presentations] [--category <a,b>] [--share <0–1>] [--exclude <list.json>] [--dry-run]',
  )
  process.exit(2)
}
const excluded = new Set(
  excludeArg
    ? JSON.parse(readFileSync(excludeArg, 'utf8')).map((e) =>
        String(typeof e === 'string' ? e : (e.template ?? e.id)).replace(/\.json$/, ''),
      )
    : [],
)

// the templates asked for: by id, then every one of the categories
const files = readdirSync(DIR).filter((f) => f.endsWith('.json'))
const load = (f) => {
  const text = readFileSync(join(DIR, f), 'utf8')
  return { file: f, text, t: JSON.parse(text) }
}
let chosen = []
if (categories.size)
  for (const f of files) {
    const item = load(f)
    if (categories.has(item.t.category)) chosen.push(item)
  }
for (const id of ids) {
  if (chosen.some((c) => c.t.id === id)) continue
  if (!files.includes(`${id}.json`)) {
    console.error(`no template ${id}`)
    process.exit(2)
  }
  chosen.push(load(`${id}.json`))
}
// the share is drawn among all the templates asked for, so a later run (with fewer
// excluded, or after some were animated) picks the same ones
const picked = new Set(
  pickShare(
    chosen.map((c) => c.t),
    share,
  ),
)
chosen = chosen.filter((c) => !excluded.has(c.t.id))
/** @typedef {ReturnType<typeof planTemplate>} Plan */
const plans = new Map(chosen.map((c) => [c, planTemplate(c.t)]))
const skipped = chosen.filter((c) => /** @type {Plan} */ (plans.get(c)).skip)
const open = chosen.filter((c) => !(/** @type {Plan} */ (plans.get(c)).skip))
const todo = open.filter((c) => picked.has(c.t))

const catalog = loadCatalog()
const counts = {}
let invalid = 0
for (const c of todo) {
  const plan = /** @type {Plan} */ (plans.get(c))
  const out = writePlan(c.text, plan)
  const errors = validateTemplate(JSON.parse(out), c.file, catalog, [])
  if (errors.length) {
    invalid++
    console.error(`✗ ${c.t.id}: ${errors.slice(0, 3).join('; ')}`)
    continue
  }
  const effects = plan.pages.reduce((n, p) => n + p.elements.size, 0)
  const what = plan.mode
    ? `${plan.mode}: ${effects} effects on ${plan.pages.length} pages`
    : `print-first: transitions taken off ${plan.strip.length} pages`
  console.log(`${dry ? '·' : '✓'} ${c.t.id}  ${what}`)
  counts[c.t.category] = (counts[c.t.category] ?? 0) + 1
  if (!dry && out !== c.text) writeFileSync(join(DIR, c.file), out)
}
const reasons = {}
for (const c of skipped)
  reasons[/** @type {Plan} */ (plans.get(c)).skip] =
    (reasons[/** @type {Plan} */ (plans.get(c)).skip] ?? 0) + 1
console.log(
  `${dry ? 'would change' : 'changed'} ${todo.length - invalid} template(s) ${JSON.stringify(counts)}; ` +
    `skipped ${skipped.length} ${JSON.stringify(reasons)}; not picked ${open.length - todo.length}; ` +
    `excluded ${excluded.size ? [...excluded].length : 0} listed`,
)
if (invalid) {
  console.error(`${invalid} template(s) would not validate: left as they were`)
  process.exit(1)
}
