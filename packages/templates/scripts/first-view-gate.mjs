// SPDX-License-Identifier: MIT
/**
 * The first-view gate of the template validator (docs/spec/motion/camera-and-web.md, 6.1,
 * First view; packages/templates/AUTHORING.md, Animations): on a website template's page the
 * entrances of the elements that start in the first view of a 1440 x 900 window, as Present
 * and the exported site play them on load, all end within 1.5 s of the page being shown (an
 * entrance's end is its section's start, its place in the section, its delay and its duration),
 * and each lasts at least 300 ms (the authored ones: a group's effect that shares its time
 * among its members is one). Loops, hovers and emphasis are not entrances and are not
 * measured. A fail blocks.
 *
 *   node scripts/first-view-gate.mjs [<id|file.json>…]   # check (all website templates, or these)
 */
import '../tools/lib/ts-imports.mjs'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const { buildTimeline, pageContext } = await import('@gladoffice/artboard/animation/timeline')
const { revealPlan } = await import('@gladoffice/artboard/animation/reveal')

/** the first view's entrances end within this many ms of the page being shown */
export const FIRST_VIEW_MS = 1500
/** an entrance in the first view lasts at least this many ms */
export const MIN_ENTRANCE_MS = 300
/** the window the first view is measured in (a website's own width is scaled to it) */
const WINDOW = { width: 1440, height: 900 }

/** @param {{ category?: string }} t */
const isWebsiteTemplate = (t) => t.category === 'website'

/**
 * One page's reveal items that start in the first view and whose first step is an entrance,
 * each with the end of its entrance steps (ms after the page is shown) and its shortest.
 * @param {any} doc a website template
 * @param {any} page one of its pages
 * @returns {{ steps: any[], end: number, shortest: number }[]}
 */
export function firstViewItems(doc, page) {
  const view = (WINDOW.height / WINDOW.width) * doc.width
  const plan = revealPlan(page, buildTimeline(page, pageContext(doc, page)), doc.width)
  const out = []
  for (const item of plan) {
    if (item.top >= view || (item.steps[0].kind ?? 'entrance') !== 'entrance') continue
    let start = 0
    let end = 0
    let shortest = Infinity
    for (const step of item.steps) {
      start += step.delay
      if ((step.kind ?? 'entrance') !== 'entrance') continue
      end = Math.max(end, item.at + start + step.duration)
      // a group's effect shares its time out among its members (inscribe): theirs is not authored
      if (!step.member && !step.chartPart) shortest = Math.min(shortest, step.duration)
    }
    out.push({ steps: item.steps, end, shortest })
  }
  return out
}

/**
 * Every page of a website template with first-view entrances: how many, when the last ends
 * and the shortest, in page order.
 * @param {any} doc
 * @returns {{ page: number, name: string, count: number, end: number, shortest: number }[]}
 */
export function firstViewEntrances(doc) {
  const rows = []
  doc.pages.forEach((page, n) => {
    const items = firstViewItems(doc, page)
    if (!items.length) return
    rows.push({
      page: n + 1,
      name: page.name ?? '',
      count: items.length,
      end: Math.round(Math.max(...items.map((i) => i.end))),
      shortest: Math.round(Math.min(...items.map((i) => i.shortest))),
    })
  })
  return rows
}

/**
 * The gate over parsed templates (the website ones among them).
 * @param {any[]} templates
 * @returns {{ errors: string[], checked: number }}
 */
export function firstViewGate(templates) {
  const errors = []
  let checked = 0
  for (const t of templates) {
    if (!isWebsiteTemplate(t)) continue
    checked++
    for (const row of firstViewEntrances(t)) {
      const at = `${t.id}.json: page ${row.page} (${row.name})`
      if (row.end > FIRST_VIEW_MS)
        errors.push(
          `${at}: its ${row.count} first-view entrance(s) end at ${row.end} ms, after ${FIRST_VIEW_MS} ms; shorten their delays and durations (tools/first-view-fit.mjs)`,
        )
      if (row.shortest < MIN_ENTRANCE_MS)
        errors.push(
          `${at}: a first-view entrance lasts ${row.shortest} ms, under ${MIN_ENTRANCE_MS} ms`,
        )
    }
  }
  return { errors, checked }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'templates')
  const ids = process.argv.slice(2).map((a) =>
    a
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.json$/, ''),
  )
  const templates = readdirSync(dir)
    .filter(
      (f) =>
        f.startsWith('website-') &&
        f.endsWith('.json') &&
        (!ids.length || ids.includes(f.slice(0, -5))),
    )
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
  const { errors, checked } = firstViewGate(templates)
  for (const e of errors) console.error(`  - ${e}`)
  console.log(`first view: ${checked} website template(s) checked, ${errors.length} fail(s)`)
  if (errors.length) process.exit(1)
}
