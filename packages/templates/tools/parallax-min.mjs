// SPDX-License-Identifier: MIT
/**
 * A parallax is clearly visible or not there (docs/spec/motion.md, 6.3): over every template
 * (or those named), a scroll parallax's strength written as a percent (10–100) becomes the
 * fraction it meant, its retired `range` goes, and a parallax that moves less than
 * PARALLAX_MIN_RATE of the scroll is taken off its element (its other effects stay). Writes
 * each file in its own formatting; prints the removed and kept counts by strength.
 *
 *   node tools/parallax-min.mjs [id…] [--dry-run] [--report file.json]
 */
import './lib/ts-imports.mjs'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const { PARALLAX_MIN_RATE, PARALLAX_STRENGTH, parallaxRates } =
  await import('../../artboard/src/animation/parallax-rate.mjs')
const { changeMembers, elementNodes } = await import('./auto-animate-core.mjs')
const { member, parseWithOffsets } = await import('./infer-roles-core.mjs')

const DIR = join(import.meta.dirname, '..', 'templates')
const args = process.argv.slice(2)
const dry = args.includes('--dry-run')
const reportAt = args.indexOf('--report')
const reportFile = reportAt >= 0 ? args.splice(reportAt, 2)[1] : null
const ids = args.filter((a) => !a.startsWith('--'))
const files = ids.length
  ? ids.map((id) => `${id.replace(/\.json$/, '')}.json`)
  : readdirSync(DIR).filter((f) => f.endsWith('.json'))

const isParallax = (a) => a?.effect === 'scroll-parallax'

/** the parallax as it should be written: a fraction for a strength, no range */
function normalised(a) {
  const params = { ...a.params }
  delete params.range
  const s = Number(params.strength)
  if (s > 1 && s <= 100) params.strength = Math.round(s * 100) / 1e4
  const out = { ...a }
  if (Object.keys(params).length) out.params = params
  else delete out.params
  return out
}

/** the strength bucket a parallax is counted in */
const bucket = (a) => {
  const s = a.params?.strength ?? PARALLAX_STRENGTH
  return s < 0.05
    ? '< 0.05'
    : s < 0.1
      ? '0.05–0.1'
      : s < 0.15
        ? '0.1–0.15'
        : s < 0.2
          ? '0.15–0.2'
          : s < 0.3
            ? '0.2–0.3'
            : '≥ 0.3'
}

const tally = {}
const kept = []
let changedFiles = 0
for (const f of files) {
  const file = join(DIR, f)
  const text = readFileSync(file, 'utf8')
  if (!text.includes('"scroll-parallax"')) continue
  const t = JSON.parse(text)
  const root = parseWithOffsets(text)
  const pageNodes = member(root, 'pages').value.items
  const edits = []
  t.pages.forEach((page, i) => {
    // normalise in place, then measure the page as it will be written
    const touched = new Map()
    const visit = (els) => {
      for (const el of els ?? []) {
        if (isParallax(el.animation) || el.animations?.some(isParallax)) {
          if (isParallax(el.animation)) el.animation = normalised(el.animation)
          if (el.animations)
            el.animations = el.animations.map((a) => (isParallax(a) ? normalised(a) : a))
          touched.set(el.id, el)
        }
        visit(el.children)
      }
    }
    visit(page.elements)
    if (!touched.size) return
    const size = { width: t.width, height: page.height ?? t.height }
    const weak = new Set()
    for (const { el, a, rate } of parallaxRates(page, size)) {
      const k = bucket(a)
      const row = (tally[k] ??= { removed: 0, kept: 0 })
      if (rate < PARALLAX_MIN_RATE) {
        row.removed++
        weak.add(el.id)
      } else {
        row.kept++
        kept.push({
          id: t.id,
          page: i,
          el: el.id,
          rate,
          strength:
            /** @type {{ params?: { strength?: number } }} */ (a).params?.strength ??
            PARALLAX_STRENGTH,
          depth: /** @type {{ depth?: number }} */ (el).depth,
        })
      }
    }
    const nodes = elementNodes(pageNodes[i])
    for (const [id, el] of touched) {
      const node = nodes.get(id)
      if (!node) continue
      const keep = (a) => !(isParallax(a) && weak.has(id))
      const set = []
      const remove = []
      if (el.animation !== undefined) {
        if (keep(el.animation)) set.push(['animation', el.animation])
        else remove.push('animation')
      }
      if (el.animations !== undefined) {
        const list = el.animations.filter(keep)
        if (list.length) set.push(['animations', list])
        else remove.push('animations')
      }
      edits.push(...changeMembers(text, node, set, remove))
    }
  })
  edits.sort((a, b) => b.pos - a.pos || (b.end ?? b.pos) - (a.end ?? a.pos))
  let out = text
  for (const e of edits) out = out.slice(0, e.pos) + e.str + out.slice(e.end ?? e.pos)
  if (out !== text) {
    changedFiles++
    if (!dry) writeFileSync(file, out)
  }
}
console.table(tally)
console.log(
  `${changedFiles} file(s) ${dry ? 'would change' : 'changed'}; ${kept.length} parallax(es) kept`,
)
if (reportFile) writeFileSync(reportFile, JSON.stringify({ tally, kept }, null, 1))
