// SPDX-License-Identifier: MIT
/**
 * Fits the first-view entrances of website templates into 1.5 s (docs/spec/motion/camera-and-web.md,
 * 6.1, First view; the validator's scripts/first-view-gate.mjs). On a page whose first-view
 * entrances end late, their timing is compressed: the delays (the stagger) shrink first, as far
 * as the page needs; only when the longest entrance alone is too long do the durations
 * shrink too, never below 300 ms (a shorter first-view entrance is raised to 300 ms). Order,
 * easing, effects and everything below the first view stay as they are. Deterministic: the same
 * template gives the same numbers. Edits the numbers in place, every other byte of the file stays.
 *
 *   node tools/first-view-fit.mjs [<id|file.json>…]        # fit all website templates, or these
 *   node tools/first-view-fit.mjs --dry [<id|file.json>…]  # list what would change
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FIRST_VIEW_MS, MIN_ENTRANCE_MS, firstViewItems } from '../scripts/first-view-gate.mjs'
import { setScalarsAt, valueAt } from './lib/json-text-edit.mjs'

/** scaled delays and durations are written in steps of this many ms */
const GRID = 10
const snap = (ms) => Math.round(ms / GRID) * GRID

/**
 * @param {any} doc
 * @param {number} pageIndex
 * @returns {Map<string, { path: (string|number)[], el: any, parent?: string }>} every element
 *   of the page by id, with its JSON path
 */
function elementsOf(doc, pageIndex) {
  const out = new Map()
  const walk = (els, path, parent) =>
    els.forEach((el, i) => {
      const at = [...path, i]
      out.set(el.id, { path: at, el, parent })
      if (el.type === 'group') walk(el.children, [...at, 'children'], el.id)
    })
  walk(doc.pages[pageIndex].elements, ['pages', pageIndex, 'elements'], undefined)
  return out
}

/** the JSON path of an element's `index`th effect (effectsOf: `animation`, then `animations`) */
const effectPath = (found, index) =>
  found.el.animation
    ? [...found.path, ...(index ? ['animations', index - 1] : ['animation'])]
    : [...found.path, 'animations', index]

/**
 * The animations the first view's entrance steps play, a list per first-view item by the id
 * of its element: each as { path, a, delay, duration } with its first numbers (a group's
 * members play its effect, so it is the group's).
 * @param {any} doc
 * @param {number} pageIndex
 */
function entranceAnimations(doc, pageIndex) {
  const found = elementsOf(doc, pageIndex)
  const seen = new Map()
  const perItem = new Map()
  for (const item of firstViewItems(doc, doc.pages[pageIndex])) {
    const list = []
    for (const step of item.steps) {
      if ((step.kind ?? 'entrance') !== 'entrance') continue
      let own = found.get(step.id)
      if (step.member && own?.parent) own = found.get(own.parent)
      if (!own) continue
      const path = effectPath(own, step.index ?? 0)
      const a = valueAt(doc, path)
      if (!a) continue
      const key = path.join('/')
      if (!seen.has(key)) seen.set(key, { path, a, delay: a.delay ?? 0, duration: a.duration })
      list.push(seen.get(key))
    }
    perItem.set(item.steps[0].id, list)
  }
  return perItem
}

/** the end of the page's last first-view entrance, ms; and the page's shortest entrance */
function measure(doc, pageIndex) {
  const items = firstViewItems(doc, doc.pages[pageIndex])
  return {
    end: Math.max(0, ...items.map((i) => i.end)),
    shortest: Math.min(Infinity, ...items.map((i) => i.shortest)),
  }
}

/** the largest `x` in [0, 1] for which `fits(x)` holds, if `fits` is monotone (falls with x) */
function largest(fits) {
  if (fits(1)) return 1
  let [lo, hi] = [0, 1]
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (fits(mid)) lo = mid
    else hi = mid
  }
  return lo
}

/**
 * Fits one page's first-view entrances, in place, and returns what changed as JSON-path edits
 * with the scales it used (delays x f, durations x g).
 * @param {any} doc
 * @param {number} pageIndex
 * @returns {{ edits: { path: (string|number)[], value: number }[], f: number, g: number }}
 */
export function fitPage(doc, pageIndex) {
  const now = measure(doc, pageIndex)
  if (now.end <= FIRST_VIEW_MS && now.shortest >= MIN_ENTRANCE_MS) return { edits: [], f: 1, g: 1 }
  const perItem = entranceAnimations(doc, pageIndex)
  const anims = [...new Set([...perItem.values()].flat())]
  /** the animations of the entrances that are too long even with no delay */
  const slow = new Set()
  /** delays x `f`, the slow entrances' durations x `g`; no entrance under 300 ms */
  const apply = (f, g) => {
    for (const x of anims) {
      x.a.delay = f === 1 ? x.delay : snap(x.delay * f)
      x.a.duration = Math.max(
        MIN_ENTRANCE_MS,
        slow.has(x) && g < 1 ? snap(x.duration * g) : x.duration,
      )
    }
    return measure(doc, pageIndex).end
  }
  // the stagger first: the largest delay scale that fits, if shrinking only the delays does
  let [f, g] = [1, 1]
  if (apply(0, 1) <= FIRST_VIEW_MS) f = largest((x) => apply(x, 1) <= FIRST_VIEW_MS)
  else {
    // an entrance is too long on its own: the ones that are (and only they) shorten by one
    // factor, as little as possible; then the stagger that still fits stays
    for (const item of firstViewItems(doc, doc.pages[pageIndex]))
      if (item.end > FIRST_VIEW_MS) for (const x of perItem.get(item.steps[0].id)) slow.add(x)
    g = largest((x) => apply(0, x) <= FIRST_VIEW_MS)
    f = largest((x) => apply(x, g) <= FIRST_VIEW_MS)
  }
  apply(f, g)
  const edits = []
  for (const x of anims) {
    if (x.a.delay !== x.delay) edits.push({ path: [...x.path, 'delay'], value: x.a.delay })
    if (x.a.duration !== x.duration)
      edits.push({ path: [...x.path, 'duration'], value: x.a.duration })
  }
  return { edits, f, g }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = fileURLToPath(new URL('../templates/', import.meta.url))
  const dry = process.argv.includes('--dry')
  const ids = process.argv
    .slice(2)
    .filter((a) => !a.startsWith('--'))
    .map((a) =>
      a
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.json$/, ''),
    )
  const files = readdirSync(dir).filter(
    (f) =>
      f.startsWith('website-') &&
      f.endsWith('.json') &&
      (!ids.length || ids.includes(f.slice(0, -5))),
  )
  let pages = 0
  let changed = 0
  for (const file of files) {
    const text = readFileSync(join(dir, file), 'utf8')
    const doc = JSON.parse(text)
    if (doc.category !== 'website') continue
    const edits = doc.pages.flatMap((_, n) => {
      const { edits } = fitPage(doc, n)
      if (edits.length) pages++
      return edits
    })
    if (!edits.length) continue
    changed++
    if (dry) console.log(`${file}: ${edits.length} number(s)`)
    else writeFileSync(join(dir, file), setScalarsAt(text, edits))
  }
  console.log(`${changed} template(s), ${pages} page(s) ${dry ? 'would change' : 'changed'}`)
}
