// SPDX-License-Identifier: Apache-2.0
// Scores candidate reading-order rules against hand-labelled template pages
// (docs/spec/ai.md, Writing it out, Reading order; fixtures in
// tests/reading-order/fixtures/, each page's slots of a role in element order with the
// order a person reads them). Run with Bun from packages/artboard:
//   bun tools/reading-order-score.ts score             the scores table
//   bun tools/reading-order-score.ts slots <id> <page>  a library page's slots, to label
//   bun tools/reading-order-score.ts changed           library pages infer.ts reads differently from the old rule
//   bun tools/reading-order-score.ts numbered          library pages whose numbered cards read out of order
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pageRoles, slotOrder, xyCut as sharedXyCut, type Box } from '../src/keep/infer'
import type { CanvasElement, Page, Template } from '../src/types'
import { readingOrderPage, type ReadingOrderLabel } from '../tests/reading-order/fixtures'

const TEMPLATES = fileURLToPath(new URL('../../templates/templates', import.meta.url))
const FIXTURES = fileURLToPath(new URL('../tests/reading-order/fixtures', import.meta.url))

interface Entry {
  id: string
  box: Box
  /** the element's place in the template's own element order */
  index: number
  /** a library slot's own box and card, for the old rule's geometric pre-sort */
  slot?: { box: Box; item?: Box }
}
type Rule = (list: Entry[]) => Entry[]

const bottom = (b: Box) => b.y + b.height
const right = (b: Box) => b.x + b.width
const cy = (b: Box) => b.y + b.height / 2
const byX = (a: Entry, b: Entry) => a.box.x - b.box.x || a.box.y - b.box.y

/** the rule before 2026-12-12: a box joins the row when it overlaps the row's span at all */
const anyOverlap: Rule = (list) => {
  const rows: { end: number; members: Entry[] }[] = []
  for (const t of [...list].sort((a, b) => a.box.y - b.box.y)) {
    const row = rows.at(-1)
    if (row && t.box.y < row.end - 1) {
      row.members.push(t)
      row.end = Math.max(row.end, bottom(t.box))
    } else rows.push({ end: bottom(t.box), members: [t] })
  }
  return rows.flatMap((r) => r.members.sort(byX))
}

/** a box joins the row when its centre lies within the row's first box */
const centreRows: Rule = (list) => {
  const rows: { first: Box; members: Entry[] }[] = []
  for (const t of [...list].sort((a, b) => a.box.y - b.box.y)) {
    const row = rows.at(-1)
    if (row && cy(t.box) < bottom(row.first)) row.members.push(t)
    else rows.push({ first: t.box, members: [t] })
  }
  return rows.flatMap((r) => r.members.sort(byX))
}

/** gaps in the boxes' projection on one axis */
function gaps(list: Entry[], lo: (b: Box) => number, hi: (b: Box) => number) {
  const out: { at: number; size: number }[] = []
  let end = -Infinity
  for (const t of [...list].sort((a, b) => lo(a.box) - lo(b.box))) {
    if (end > -Infinity && lo(t.box) > end) out.push({ at: lo(t.box), size: lo(t.box) - end })
    end = Math.max(end, hi(t.box))
  }
  return out
}

/** recursive XY-cut on the widest gap, as infer.ts reads a role */
const xyCut: Rule = (list) => sharedXyCut(list, (e) => e.box)

/** recursive XY-cut that splits on any row gap before a column gap */
const xyCutRowsFirst: Rule = (list) => {
  if (list.length < 2) return list
  const widest = (g: { at: number; size: number }[]) =>
    g.reduce<{ at: number; size: number } | undefined>(
      (m, x) => (!m || x.size > m.size ? x : m),
      undefined,
    )
  const y = widest(gaps(list, (b) => b.y, bottom))
  const x = y ? undefined : widest(gaps(list, (b) => b.x, right))
  if (y)
    return [
      ...xyCutRowsFirst(list.filter((t) => t.box.y < y.at)),
      ...xyCutRowsFirst(list.filter((t) => t.box.y >= y.at)),
    ]
  if (x)
    return [
      ...xyCutRowsFirst(list.filter((t) => t.box.x < x.at)),
      ...xyCutRowsFirst(list.filter((t) => t.box.x >= x.at)),
    ]
  return centreRows(list)
}

/** columns (x runs) taller than wide, each holding more than one box: read column by column */
const columnMajor: Rule = (list) => {
  const cols: { end: number; members: Entry[] }[] = []
  for (const t of [...list].sort((a, b) => a.box.x - b.box.x)) {
    const col = cols.at(-1)
    if (col && t.box.x < col.end) {
      col.members.push(t)
      col.end = Math.max(col.end, right(t.box))
    } else cols.push({ end: right(t.box), members: [t] })
  }
  const tall = (m: Entry[]) => {
    const h = Math.max(...m.map((t) => bottom(t.box))) - Math.min(...m.map((t) => t.box.y))
    const w = Math.max(...m.map((t) => right(t.box))) - Math.min(...m.map((t) => t.box.x))
    return m.length > 1 && h > w
  }
  if (cols.length > 1 && cols.every((c) => tall(c.members)))
    return cols.flatMap((c) => c.members.sort((a, b) => a.box.y - b.box.y))
  return centreRows(list)
}

const elementOrder: Rule = (list) => [...list].sort((a, b) => a.index - b.index)

/** the next box wholly above the previous one, in the same column */
const stepsBack = (list: Entry[]) =>
  list.some((b, i) => {
    const a = list[i - 1]
    return (
      !!a &&
      bottom(b.box) <= a.box.y &&
      Math.min(right(a.box), right(b.box)) - Math.max(a.box.x, b.box.x) >
        Math.min(a.box.width, b.box.width) / 2
    )
  })

const elementOrElse =
  (geometric: Rule): Rule =>
  (list) => {
    const own = elementOrder(list)
    return stepsBack(own) ? geometric(list) : own
  }

const RULES: Record<string, Rule> = {
  'old: rows joined on any overlap': anyOverlap,
  'centre-in-first-box rows': centreRows,
  'XY-cut, widest gap': xyCut,
  'XY-cut, rows first': xyCutRowsFirst,
  'column-major when columns are taller than wide': columnMajor,
  'element order': elementOrder,
  'element order, else old rows': elementOrElse(anyOverlap),
  'element order, else centre rows': elementOrElse(centreRows),
  'element order, else XY-cut': elementOrElse(xyCut),
}

// ── scoring ─────────────────────────────────────────────────────────

const labels = (): (ReadingOrderLabel & { family: string })[] =>
  readdirSync(FIXTURES)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) =>
      (JSON.parse(readFileSync(join(FIXTURES, f), 'utf8')) as ReadingOrderLabel[]).map((l) => ({
        ...l,
        family: f.slice(0, -5),
      })),
    )

/** pairs in the same order, and pairs in all */
function pairs(got: string[], want: string[]) {
  const at = new Map(got.map((id, i) => [id, i]))
  let same = 0
  let all = 0
  for (let i = 0; i < want.length; i++)
    for (let j = i + 1; j < want.length; j++) {
      all++
      if (at.get(want[i]!)! < at.get(want[j]!)!) same++
    }
  return { same, all }
}

/** each labelled role's ids as infer.ts orders them on the fixture page */
function inferred(l: ReadingOrderLabel): Record<string, string[]> {
  const page = readingOrderPage(l)
  const { slots } = pageRoles(page, { width: l.size[0], height: l.size[1] }, 'template', 1, 3)
  const out: Record<string, string[]> = {}
  for (const s of slots) (out[s.role] ??= []).push(s.el.id)
  return out
}

function score() {
  const set = labels()
  const rules: [string, (l: ReadingOrderLabel, role: string) => string[]][] = [
    ...Object.entries(RULES).map(
      ([name, rule]) =>
        [
          name,
          (l: ReadingOrderLabel, role: string) =>
            rule(
              l.slots[role]!.map((s, index) => ({
                id: s.id,
                index,
                box: { x: s.box[0], y: s.box[1], width: s.box[2], height: s.box[3] },
              })),
            ).map((e) => e.id),
        ] as [string, (l: ReadingOrderLabel, role: string) => string[]],
    ),
    ['infer.ts (as implemented)', (l, role) => inferred(l)[role] ?? []],
  ]
  console.log(`${set.length} pages, ${new Set(set.map((l) => l.family)).size} families`)
  console.log('| rule | pages read exactly right | pairs in order | pages wrong |')
  console.log('| --- | --- | --- | --- |')
  for (const [name, order] of rules) {
    let exact = 0
    let same = 0
    let all = 0
    const wrong: string[] = []
    for (const l of set) {
      let ok = true
      for (const [role, want] of Object.entries(l.order)) {
        const got = order(l, role)
        const p = pairs(got, want)
        same += p.same
        all += p.all
        if (got.join() !== want.join()) ok = false
      }
      if (ok) exact++
      else wrong.push(`${l.template}#${l.page}`)
    }
    const pct = Math.round((exact / set.length) * 100)
    console.log(
      `| ${name} | ${exact}/${set.length} (${pct} %) | ${((same / all) * 100).toFixed(1)} % | ${wrong.length} |`,
    )
    if (process.argv.includes('--wrong')) for (const w of wrong) console.log(`    ${w}`)
  }
}

// ── the library ─────────────────────────────────────────────────────

const load = (id: string) =>
  JSON.parse(readFileSync(join(TEMPLATES, `${id}.json`), 'utf8')) as Template

function elementIndex(page: Page) {
  const index = new Map<string, number>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      index.set(el.id, index.size)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  return index
}

/** each role with two or more slots: its slots in infer.ts's order */
function queues(t: Template, p: number, singles = false): Map<string, Entry[]> {
  const page = t.pages[p]!
  const index = elementIndex(page)
  const size = { width: t.width, height: t.height }
  const { slots } = pageRoles(page, size, 'template', p, t.pages.length)
  const out = new Map<string, Entry[]>()
  for (const s of slots) {
    const e = {
      id: s.el.id,
      box: s.card ?? s.box,
      index: index.get(s.el.id) ?? 0,
      slot: { box: s.box, item: s.card },
    }
    out.set(s.role, [...(out.get(s.role) ?? []), e])
  }
  if (!singles) for (const [role, list] of out) if (list.length < 2) out.delete(role)
  return out
}

function slots(id: string, p: number) {
  const t = load(id)
  const out: Record<string, unknown> = {}
  for (const [role, list] of queues(t, p))
    out[role] = list.map((e) => ({
      id: e.id,
      box: [e.box.x, e.box.y, e.box.width, e.box.height].map(Math.round),
      ...Object.fromEntries(Object.entries(RULES).map(([n, r]) => [n, r(list).indexOf(e)])),
    }))
  console.log(JSON.stringify({ template: t.id, page: p, size: [t.width, t.height], slots: out }))
}

/** pages the old rule read in another order, and pages that throw */
/**
 * Whether infer.ts reads a role of the page in another order than the old rule, replayed
 * as it ran: every slot in element order, sorted together by slotOrder (not
 * transitive, so not the same as sorting each role alone), then rows per role
 */
export function readsOtherwise(t: Template, p: number): boolean {
  const lists = [...queues(t, p, true).entries()]
  const all = lists
    .flatMap(([role, l]) => l.map((e) => ({ ...e, role })))
    .sort((a, b) => a.index - b.index)
    .sort((a, b) => slotOrder(a.slot!, b.slot!))
  const key = (l: Entry[]) => l.map((e) => e.id).join()
  return lists.some(([role, l]) => key(anyOverlap(all.filter((e) => e.role === role))) !== key(l))
}

function changed() {
  let pages = 0
  let differ = 0
  let failed = 0
  let cut = 0
  const ids = readdirSync(TEMPLATES)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
  for (const id of ids) {
    const t = load(id)
    for (let p = 0; p < t.pages.length; p++) {
      pages++
      try {
        if (readsOtherwise(t, p)) differ++
        if ([...queues(t, p).values()].some((l) => stepsBack(elementOrder(l)))) cut++
      } catch (err) {
        failed++
        console.error(`${id} ${p}: ${err}`)
      }
    }
  }
  console.log(
    `${ids.length} templates, ${pages} pages: ${differ} read in another order, ${cut} with a role read by XY-cut, ${failed} failed`,
  )
}

/**
 * Pages whose numbered slots (a role's texts are 1…n, as card numbers) are read out of
 * their numbers' order: cards written in reverse, which only the template's data can fix
 */
function numbered() {
  for (const id of readdirSync(TEMPLATES)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))) {
    const t = load(id)
    const size = { width: t.width, height: t.height }
    t.pages.forEach((page, p) => {
      const { slots } = pageRoles(page, size, 'template', p, t.pages.length)
      for (const role of new Set(slots.map((s) => s.role))) {
        const texts = slots
          .filter((s) => s.role === role && s.el.type === 'text')
          .map((s) => (s.el.type === 'text' ? s.el.text.trim() : ''))
        const n = texts.map((x) => (/^\d{1,2}\.?$/.test(x) ? parseInt(x, 10) : NaN))
        const inOrder = n.every((v, i) => v === i + 1)
        const isOneToN = [...n].sort((x, y) => x - y).every((v, i) => v === i + 1)
        if (role !== 'stat' && n.length > 1 && isOneToN && !inOrder)
          console.log(`${id} ${p} ${role}: ${texts.join(' ')}`)
      }
    })
  }
}

const [cmd, a, b] = process.argv.slice(2)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (cmd === 'score') score()
  else if (cmd === 'slots') slots(a!, Number(b ?? 0))
  else if (cmd === 'changed') changed()
  else if (cmd === 'numbered') numbered()
  else console.error('usage: score [--wrong] | slots <id> <page> | changed | numbered')
}
