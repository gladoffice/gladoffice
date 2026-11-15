#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Settle the stored geometry of website and app templates (docs/spec/auto-layout.md,
 * Settled geometry): each template opens in the real editor (packages/artboard/dev/settle.html,
 * headless Chromium), every page is drawn until the measured text heights, the pictures'
 * aspects and the relayout an edit runs change nothing more, and the settled boxes are written
 * back where they differ from the stored ones by more than 0.5 px. Only x, y, width and height
 * (and a laid-out page's height) change; every other byte of the file stays. A child hidden at
 * desktop that a shrinking stack leaves below it moves inside it (its stored box draws nothing).
 *
 *   node tools/settle-geometry.mjs [ids file | id…] [--all] [--write] [--report out.jsonl]
 *        [--shard i/n]
 * Without --write it only reports. One JSON line per template: what moved and by how much.
 */
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT, inlineAssetsForRender, withRenderPage } from './lib/browser.mjs'
import { jsonSpans } from './images/shape-pictures-core.mjs'
import { setAt } from './lib/json-text-edit.mjs'

const args = process.argv.slice(2)
const flag = (k) => {
  const i = args.indexOf(k)
  return i >= 0 && !!args.splice(i, 1)
}
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const write = flag('--write')
const all = flag('--all')
const report = opt('--report')
const DIR = join(TEMPLATES_ROOT, 'templates')
const shard = opt('--shard')
/** a difference this small is the layout's rounding, never a move */
const TOL = 0.5

let ids = all
  ? readdirSync(DIR).map((f) => f.replace(/\.json$/, ''))
  : args.flatMap((a) =>
      a.endsWith('.txt') ? readFileSync(a, 'utf8').split('\n') : [a.replace(/\.json$/, '')],
    )
ids = ids.map((s) => s.trim()).filter(Boolean)
if (all) ids = ids.filter((id) => /^(website|mobile-app)-/.test(id))
if (shard) {
  const [i, n] = shard.split('/').map(Number)
  ids = ids.filter((_, k) => k % n === i)
}
if (!ids.length) {
  console.error(
    'usage: node tools/settle-geometry.mjs [ids file | id…] [--all] [--write] [--report out.jsonl] [--shard i/n]',
  )
  process.exit(2)
}

const KEYS = ['x', 'y', 'width', 'height']
const r2 = (n) => Math.round(n * 100) / 100

/**
 * The edits that bring the stored pages to the settled ones: [path, value] pairs, and what
 * they move (elements, texts whose box changes size, the largest change).
 */
function edits(t, settled) {
  const out = []
  let elements = 0
  const texts = []
  let worst = 0
  t.pages.forEach((page, pi) => {
    const after = settled[pi]
    if (!after) return
    if (
      after.height !== undefined &&
      (page.height === undefined || Math.abs(after.height - page.height) > TOL)
    ) {
      out.push([['pages', pi, 'height'], Math.round(after.height)])
      worst = Math.max(worst, Math.abs(after.height - (page.height ?? 0)))
    }
    const walk = (els, now, path, frame) =>
      els.forEach((el, i) => {
        const s = now[i]
        if (!s || s.id !== el.id) throw new Error(`${t.id}: page ${pi} changed shape at ${el.id}`)
        // a child hidden here takes no room in its stack: when the stack shrinks, its stored
        // box (which draws nothing here) moves inside it
        if (
          frame?.autoLayout &&
          s.hidden &&
          !s.layout?.absolute &&
          s.y + s.height > frame.height + TOL
        )
          s.y = r2(Math.max(0, frame.height - s.height))
        let moved = false
        for (const k of KEYS) {
          const d = Math.abs(s[k] - el[k])
          if (d > TOL) {
            out.push([[...path, i, k], r2(s[k])])
            worst = Math.max(worst, d)
            moved = true
          }
        }
        if (moved) {
          elements++
          if (
            el.type === 'text' &&
            (Math.abs(s.width - el.width) > TOL || Math.abs(s.height - el.height) > TOL)
          )
            texts.push(el.id)
        }
        if (el.type === 'group') walk(el.children, s.children ?? [], [...path, i, 'children'], s)
      })
    walk(page.elements, after.elements, ['pages', pi, 'elements'])
  })
  return { out, elements, texts, worst: r2(worst) }
}

/** the file with numbers replaced in place (one parse; a missing key goes through setAt) */
function applied(text, list) {
  const root = jsonSpans(text)
  const at = (path) => {
    let node = root
    for (const step of path) {
      if (!node) return null
      node =
        node.type === 'object'
          ? (node.entries.find((e) => e.key === step)?.node ?? null)
          : node.type === 'array'
            ? (node.items[step] ?? null)
            : null
    }
    return node
  }
  const spans = []
  const missing = []
  for (const [path, value] of list) {
    const node = at(path)
    if (node) spans.push([node.start, node.end, JSON.stringify(value)])
    else missing.push([path, value])
  }
  spans.sort((a, b) => b[0] - a[0])
  for (const [s, e, v] of spans) text = text.slice(0, s) + v + text.slice(e)
  for (const [path, value] of missing) text = setAt(text, path, value)
  return text
}

let changed = 0
let done = 0
await withRenderPage(
  async (page) => {
    await page.setViewportSize({ width: 1600, height: 1000 })
    for (const id of ids) {
      const file = join(DIR, `${id}.json`)
      const text = readFileSync(file, 'utf8')
      const t = JSON.parse(text)
      let row
      try {
        // pictures in, so their aspects are what the editor reads
        const shown = inlineAssetsForRender(t, { fields: ['image'] })
        const { pages, rounds } = await page.evaluate((tpl) => window.__settle(tpl), shown)
        const { out, elements, texts, worst } = edits(t, pages)
        if (out.length && write) writeFileSync(file, applied(text, out))
        if (out.length) changed++
        row = { id, edits: out.length, elements, texts, worst, rounds }
      } catch (error) {
        row = {
          id,
          error: String(/** @type {Error | undefined} */ (error)?.message ?? error).slice(0, 300),
        }
      }
      done++
      if (report) appendFileSync(report, `${JSON.stringify(row)}\n`)
      if (row.error || row.edits) console.log(JSON.stringify(row))
    }
  },
  { page: 'settle.html', ready: '__settle' },
)
console.error(`${done} templates, ${changed} ${write ? 'written' : 'would change'}`)
