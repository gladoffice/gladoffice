#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Reading order of right-to-left templates (docs/spec/template-semantics.md, Reading order of
 * right-to-left templates): a template in Arabic, Hebrew, Persian or Urdu is exported with
 * `dir="rtl"`, so an auto-layout row runs its children from the right edge in array order. Its
 * rows must therefore store their children in reading order. Some were stored hand-reversed (the
 * row drawn left to right as it should look), so the export mirrored them again: the brand at
 * the left, the home tab last, a body before its heading. This tool finds such rows from what
 * their children say and reverses them, with the breakpoints' `order` overrides kept in step.
 *
 *   node tools/rtl-reading-order.mjs [ids… | --rtl] [--write] [--report out.json] [--quiet]
 *
 * Signals per row and breakpoint (the children in the order the layout places them):
 *  - brand: the brand (a text or picture with role `brand`) at one end of the row starts it;
 *  - pages: links to the template's pages (navigation, tabs) run in page order, home first;
 *  - pairs: a heading (heading, title, eyebrow) comes before the body-like text next to it
 *    (body, caption, subtitle);
 *  - numbers: numbered children (1 2 3, ١ ٢ ٣) count up;
 *  - stat: a figure before its label;
 *  - ids: ids the author numbered (card0 card1, detail-a detail-b) count up (desktop only: a
 *    breakpoint's own `order` is deliberate).
 * A row whose signals all say "reversed" is reversed (its children's side margins and its side
 * padding change sides, so its spacing stays as drawn, mirrored); a footer whose brand starts it
 * but whose links run backwards turns only its links round. A row with signals both ways, without
 * any signal, or whose children overlap by a negative side margin stays as it is.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { documentLanguage } from '../scripts/detect-lang.mjs'
import { jsonSpans } from './images/shape-pictures-core.mjs'
import { setAt } from './lib/json-text-edit.mjs'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const DIR = join(ROOT, 'templates')
const BPS = ['desktop', 'tablet', 'phone']

/** every text of a template, as the HTML export reads its language */
function templateText(t) {
  const out = []
  const visit = (els) => {
    for (const e of els) {
      if (e.type === 'text') out.push(e.text)
      if (e.children) visit(e.children)
    }
  }
  for (const p of t.pages) visit(p.elements)
  return out.join('\n')
}

/** whether the template's export runs right to left */
export const isRtlTemplate = (t) => documentLanguage(templateText(t), 'en').dir === 'rtl'

const override = (el, bp) => (bp === 'desktop' ? {} : (el.responsive?.[bp] ?? {}))

/** the row's direction at a breakpoint (overrides cascade desktop → tablet → phone) */
function directionAt(g, bp) {
  let d = g.autoLayout?.direction
  for (const b of BPS.slice(1, BPS.indexOf(bp) + 1))
    d = g.responsive?.[b]?.autoLayout?.direction ?? d
  return d
}

/** a child's breakpoint value of `pick`, cascading desktop → tablet → phone */
function cascade(el, bp, pick) {
  let v = pick(el)
  for (const b of BPS.slice(1, BPS.indexOf(bp) + 1)) {
    const o = el.responsive?.[b]
    const w = o ? pick(o) : undefined
    if (w !== undefined) v = w
  }
  return v
}

/** the children a breakpoint lays out in the flow, in the order it places them */
export function flowAt(g, bp) {
  return g.children
    .map((c, i) => ({ c, i, order: bp === 'desktop' ? undefined : override(c, bp).order }))
    .filter(
      ({ c }) => !cascade(c, bp, (e) => e.layout?.absolute) && !cascade(c, bp, (e) => e.hidden),
    )
    .map((x) => ({ ...x, key: x.order ?? x.i }))
    .sort((a, b) => a.key - b.key || a.i - b.i)
}

const texts = (el) => (el.type === 'text' ? [el] : (el.children ?? []).flatMap(texts))
/** the role a child stands for: its own, else its single text's */
function roleOf(el) {
  if (el.role) return el.role
  const ts = texts(el)
  return ts.length === 1 ? ts[0].role : undefined
}

const HEAD = new Set(['heading', 'title', 'eyebrow'])
const BODY = new Set(['body', 'caption', 'subtitle'])

const DIGITS = { '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4, '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9 }
for (let d = 0; d < 10; d++) DIGITS[String.fromCharCode(0x06f0 + d)] = d
/** the number a numbering text stands for (1, ٠٢, 3., «2. Title», «Step 3»), or null */
export function numberOf(text) {
  const s = text.trim().replace(/[٠-٩۰-۹]/g, (c) => String(DIGITS[c]))
  const m =
    /^0*(\d{1,2})[.)]?$/.exec(s) ??
    /^0*(\d{1,2})[.)]\s+\S/.exec(s) ??
    /^(?:step|الخطوة|خطوة|مرحلة|مرحله|שלב)\s*0*(\d{1,2})$/i.exec(s)
  return m ? Number(m[1]) : null
}
/** a child's number: its first numbering text */
function childNumber(el) {
  for (const t of texts(el)) {
    const n = numberOf(t.text)
    if (n !== null) return n
  }
  return null
}

/** the brand, or a group led by it (a footer's brand and its line) */
const isBrand = (c) => c.role === 'brand' || (c.type === 'group' && texts(c)[0]?.role === 'brand')

/** the page a navigation child links to (not the brand's or a call to action's link) */
function linkedPage(c, pageIndex) {
  if (isBrand(c) || c.role === 'cta') return undefined
  const ts = c.link?.page ? [c] : texts(c).filter((t) => t.link?.page && t.role !== 'cta')
  return ts.length === 1 ? pageIndex.get(ts[0].link.page) : undefined
}

/** the page order of a sequence's links (null when they do not run one way) */
function pageRun(seq, pageIndex) {
  const linked = seq.map((c) => linkedPage(c, pageIndex)).filter((p) => p !== undefined)
  if (linked.length < 2 || new Set(linked).size !== linked.length) return null
  const w = linked.length >= 3 ? 3 : 2
  if (linked.every((p, i) => !i || p > linked[i - 1])) return w
  if (linked.every((p, i) => !i || p < linked[i - 1])) return -w
  return null
}

const GENERATED =
  /(^|-)al-\d+$|^(text|shape|group|image|picture|line|path|art|el|element|e|g|t|s)-?\d+$/
/** ids alike but for one counting part (a b c, 1 2 3): +1 counting up, −1 down, else null */
export function idRun(ids) {
  // ids a converter or an editor numbered (home-al-3, text-2, e14) say nothing of the author
  if (ids.length < 2 || ids.some((id) => GENERATED.test(id))) return null
  const parts = ids.map((id) => id.split(/(\d+|(?<=[-_])[a-z](?=[-_]|$))/))
  const len = parts[0].length
  if (len < 2 || parts.some((p) => p.length !== len)) return null
  // exactly one part differs between the ids
  const differ = [...Array(len).keys()].filter((k) => new Set(parts.map((p) => p[k])).size > 1)
  if (differ.length !== 1) return null
  const vals = parts.map((p) => p[differ[0]])
  const num = vals.map((v) =>
    /^\d+$/.test(v) ? Number(v) : /^[a-z]$/.test(v) ? v.charCodeAt(0) - 96 : NaN,
  )
  if (num.some(Number.isNaN)) return null
  if (num.every((x, i) => !i || x === num[i - 1] + 1)) return 1
  if (num.every((x, i) => !i || x === num[i - 1] - 1)) return -1
  return null
}

/** the signals of one sequence of children: +w reading order, −w reversed */
export function signals(seq, pageIndex, { ids = true } = {}) {
  const out = []
  const n = seq.length
  if (n < 2) return out
  // the brand at one end starts the row
  const brands = seq.map((c, i) => (isBrand(c) ? i : -1)).filter((i) => i >= 0)
  if (brands.length === 1) {
    if (brands[0] === 0) out.push(['brand', 3])
    else if (brands[0] === n - 1) out.push(['brand', -3])
  }
  // links to pages run in page order
  const pagesRun = pageRun(seq, pageIndex)
  if (pagesRun) out.push(['pages', pagesRun])
  // a heading before the body next to it
  if (n === 2 || n === 3) {
    for (let i = 0; i + 1 < n; i++) {
      const a = roleOf(seq[i])
      const b = roleOf(seq[i + 1])
      if (HEAD.has(a) && BODY.has(b)) out.push(['pair', 2])
      else if (BODY.has(a) && HEAD.has(b)) out.push(['pair', -2])
    }
  }
  // statistics: the figure before its label
  if (n === 2) {
    const [a, b] = seq.map(roleOf)
    if (a === 'stat' && b === 'stat-label') out.push(['stat', 1])
    else if (a === 'stat-label' && b === 'stat') out.push(['stat', -1])
  }
  // ids that count (detail-a, detail-b; tab1, tab2): the order the author wrote them in
  const run = ids && idRun(seq.map((c) => c.id))
  if (run) out.push(['ids', run])
  // numbered children count up
  const numbered = seq.map(childNumber).filter((x) => x !== null)
  if (
    numbered.length >= 2 &&
    numbered.length >= n - 1 &&
    new Set(numbered).size === numbered.length
  ) {
    const w = numbered.length >= 3 ? 3 : 2
    if (numbered.every((x, i) => !i || x > numbered[i - 1])) out.push(['numbers', w])
    else if (numbered.every((x, i) => !i || x < numbered[i - 1])) out.push(['numbers', -w])
  }
  return out
}

/**
 * What a sequence needs: nothing, reversing, or (a brand that starts it, then links in reverse
 * page order: a footer) its links in reverse among their own places
 */
export function actionOf(seq, pageIndex, opts) {
  const sigs = signals(seq, pageIndex, opts)
  const v = verdictOf(sigs)
  if (v === 'reversed') return 'reverse'
  if (
    v === 'conflict' &&
    isBrand(seq[0]) &&
    sigs.every(([k, w]) => (k === 'brand' ? w > 0 : w < 0))
  )
    return /** @type {number} */ (pageRun(seq.slice(1), pageIndex)) < 0 ? 'reverse-links' : null
  return null
}

/** reading order, reversed, a conflict between signals, or no signal */
export function verdictOf(sigs) {
  if (!sigs.length) return 'none'
  const pos = sigs.some(([, w]) => w > 0)
  const neg = sigs.some(([, w]) => w < 0)
  return pos && neg ? 'conflict' : pos ? 'reading' : 'reversed'
}

/** every auto-layout group of a template, with its JSON path */
function* groups(t) {
  for (let pi = 0; pi < t.pages.length; pi++) {
    const walk = function* (els, path) {
      for (let i = 0; i < els.length; i++) {
        const e = els[i]
        if (e.type !== 'group') continue
        const p = [...path, i]
        if (e.autoLayout) yield { page: pi, el: e, path: p }
        yield* walk(e.children, [...p, 'children'])
      }
    }
    yield* walk(t.pages[pi].elements, ['pages', pi, 'elements'])
  }
}

/**
 * What each row of a template says about its order: per breakpoint where the group runs as a
 * row (or, at tablet and phone, has an order of its own), the signals and the verdict.
 */
export function analyse(t) {
  const pageIndex = new Map(t.pages.map((p, i) => [p.id, i]))
  const rows = []
  for (const { page, el, path } of groups(t)) {
    const per = {}
    for (const bp of BPS) {
      const row = directionAt(el, bp) === 'row'
      const ordered =
        bp !== 'desktop' && el.children.some((c) => override(c, bp).order !== undefined)
      if (bp === 'desktop' ? !row : !row && !ordered) continue
      const seq = flowAt(el, bp).map((x) => x.c)
      const sigs = signals(seq, pageIndex)
      per[bp] = { verdict: verdictOf(sigs), signals: sigs, ids: seq.map((c) => c.id) }
    }
    if (Object.keys(per).length) rows.push({ page, id: el.id, path, per })
  }
  return rows
}

/**
 * The text with the left and right insets (`key` of `part`: a margin of `layout`, a padding of
 * `autoLayout`) of the element at `path` swapped, at desktop and at each breakpoint
 */
function mirrorSides(text, path, part, key) {
  const el = at(JSON.parse(text), path)
  const swap = (o, p) => {
    const m = o?.[part]?.[key]
    if (!m || (m.l ?? 0) === (m.r ?? 0)) return
    text = setAt(text, [...p, part, key], { ...m, l: m.r ?? 0, r: m.l ?? 0 })
  }
  swap(el, path)
  for (const bp of ['tablet', 'phone']) swap(el.responsive?.[bp], [...path, 'responsive', bp])
  return text
}

/** a child pulled over its neighbour by a negative side margin */
const overlaps = (c) => (c.layout?.margin?.l ?? 0) < 0 || (c.layout?.margin?.r ?? 0) < 0
const at = (t, path) => path.reduce((o, k) => o[k], t)
const hasOrder = (el, bp) => el.children.some((c) => override(c, bp).order !== undefined)
/** a breakpoint's own order is deliberate (a picture first on a phone): ids never overrule it */
const BP = { ids: false }
const sigText = (sigs) => sigs.map(([k, w]) => `${k}${w}`).join(' ')

/**
 * A reading-order fix of one template's JSON text (every other byte kept): each desktop row
 * whose children read reversed gets its flow children in reverse (absolute children keep their
 * places in the paint order); a breakpoint that sets an order of its own keeps its sequence, or
 * turns it round where that sequence reads reversed too.
 */
export function fixText(text) {
  let t = JSON.parse(text)
  const changes = []
  const pageIndex = new Map(t.pages.map((p, i) => [p.id, i]))
  // the deepest rows first: reordering a row never moves the paths of the rows inside it
  const paths = [...groups(t)]
    .map((g) => ({ page: g.page, path: g.path }))
    .sort((a, b) => b.path.length - a.path.length)
  for (const { page, path } of paths) {
    t = JSON.parse(text)
    const el = at(t, path)
    if (directionAt(el, 'desktop') !== 'row') continue
    const flow = flowAt(el, 'desktop')
    const seq = flow.map((x) => x.c)
    // children that overlap by design (a negative side margin) are a composition, not a sequence
    if (seq.some(overlaps)) continue
    const action = actionOf(seq, pageIndex)
    if (!action) continue
    // the sequence each breakpoint with orders of its own should keep
    const keep = {}
    for (const bp of ['tablet', 'phone'])
      if (hasOrder(el, bp)) {
        const old = flowAt(el, bp).map((x) => x.c)
        keep[bp] = turned(old, actionOf(old, pageIndex, BP), pageIndex).map((c) => c.id)
      }
    // the flow children's slots in the array, filled in the new order
    const slots = flow.map((x) => x.i).sort((a, b) => a - b)
    const moved = turned(
      slots.map((i) => el.children[i]),
      action,
      pageIndex,
    )
    const perm = el.children.map((c, i) => i)
    slots.forEach((slot, k) => (perm[slot] = el.children.indexOf(moved[k])))
    text = permuteArray(text, [...path, 'children'], perm)
    // the turned children keep their spacing as drawn, mirrored: side margins change sides
    for (const slot of slots)
      if (action === 'reverse' || linkedPage(el.children[perm[slot]], pageIndex) !== undefined)
        text = mirrorSides(text, [...path, 'children', slot], 'layout', 'margin')
    if (action === 'reverse') text = mirrorSides(text, path, 'autoLayout', 'padding')
    changes.push({
      page,
      id: el.id,
      bp: 'desktop',
      action,
      signals: sigText(signals(seq, pageIndex)),
    })
    for (const [bp, want] of Object.entries(keep)) text = keepSequence(text, path, bp, want)
  }
  // a row left as it is whose breakpoint order reads reversed: that sequence turned round
  t = JSON.parse(text)
  for (const { page, el, path } of [...groups(t)])
    for (const bp of ['tablet', 'phone']) {
      if (!hasOrder(el, bp)) continue
      const seq = flowAt(at(JSON.parse(text), path), bp).map((x) => x.c)
      const action = actionOf(seq, pageIndex, BP)
      if (!action) continue
      changes.push({ page, id: el.id, bp, action, signals: sigText(signals(seq, pageIndex, BP)) })
      text = keepSequence(
        text,
        path,
        bp,
        turned(seq, action, pageIndex).map((c) => c.id),
      )
    }
  return { text, changes }
}

/** a sequence after an action: reversed, or its links in reverse */
function turned(seq, action, pageIndex) {
  if (action === 'reverse') return [...seq].reverse()
  if (action !== 'reverse-links') return seq
  // the links change places among themselves; the brand and the rest stay
  const at = seq
    .map((c, i) => (linkedPage(c, pageIndex) !== undefined ? i : -1))
    .filter((i) => i >= 0)
  const out = [...seq]
  at.forEach((i, k) => (out[i] = seq[at[at.length - 1 - k]]))
  return out
}

/** the text with the breakpoint's flow of the group at `path` in the order `want` (ids) */
function keepSequence(text, path, bp, want) {
  const el = at(JSON.parse(text), path)
  const now = flowAt(el, bp).map((x) => x.c.id)
  if (now.join() === want.join()) return text
  want.forEach((id, k) => {
    const ci = el.children.findIndex((c) => c.id === id)
    const c = el.children[ci]
    text = setAt(text, [...path, 'children', ci, 'responsive'], {
      ...(c.responsive ?? {}),
      [bp]: { ...(c.responsive?.[bp] ?? {}), order: k },
    })
  })
  return text
}

/** the text with the array at `path` reordered: item i of the result is item perm[i] (separators kept) */
export function permuteArray(text, path, perm) {
  let node = jsonSpans(text)
  for (const step of path)
    node = node.type === 'object' ? node.entries.find((e) => e.key === step).node : node.items[step]
  const items = node.items
  if (perm.every((p, i) => p === i)) return text
  const parts = items.map((it) => text.slice(it.start, it.end))
  const seps = items.slice(1).map((it, i) => text.slice(items[i].end, it.start))
  const mid = perm.map((p, i) => parts[p] + (seps[i] ?? '')).join('')
  return text.slice(0, items[0].start) + mid + text.slice(items.at(-1).end)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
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
  const quiet = flag('--quiet')
  const rtlAll = flag('--rtl')
  const report = opt('--report')
  const all = readdirSync(DIR)
    .filter((f) => /^(website|mobile-app)-.*\.json$/.test(f))
    .map((f) => f.slice(0, -5))
  const ids = rtlAll
    ? all.filter((id) => isRtlTemplate(JSON.parse(readFileSync(join(DIR, `${id}.json`), 'utf8'))))
    : args.flatMap((a) =>
        a.endsWith('.txt') ? readFileSync(a, 'utf8').split(/\s+/).filter(Boolean) : [a],
      )
  const out = {}
  for (const id of ids) {
    const file = join(DIR, `${id}.json`)
    const text = readFileSync(file, 'utf8')
    const t = JSON.parse(text)
    const rows = analyse(t)
    const fix = fixText(text)
    out[id] = { rows, changes: fix.changes }
    if (write && fix.text !== text) writeFileSync(file, fix.text)
    if (!quiet) {
      const count = (v) =>
        rows.filter((r) => Object.values(r.per).some((p) => p.verdict === v)).length
      console.log(
        `${id}: ${fix.changes.length} fixed; rows reversed ${count('reversed')}, reading ${count('reading')}, conflict ${count('conflict')}`,
      )
      for (const c of fix.changes)
        console.log(`  p${c.page + 1} ${c.id} ${c.bp} ${c.action}: ${c.signals}`)
    }
  }
  if (report) writeFileSync(report, JSON.stringify(out, null, 1))
}
