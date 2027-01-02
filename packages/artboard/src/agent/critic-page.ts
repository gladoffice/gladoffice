// SPDX-License-Identifier: Apache-2.0
import type { ArtboardDocument, CanvasElement, Fill, ImageElement } from '../types'
import { pictureHeaderSize } from '../utils/picture-header-size'
import {
  area,
  CJK_RE,
  fillColor,
  GROUND_DECO,
  hex,
  intersect,
  parse,
  push,
  quote,
  r1,
  union,
  type Ctx,
  type Item,
  type TextInfo,
} from './critic-base'
import { inside, RECT_SHAPES, STROKE_SEEN } from './critic-shapes'
import { pageDeadEnds } from './site-dead-ends'
import type { Box, Draft, Rgb } from './critic-types'

interface Anchor {
  item: Item
  v: number
}

/** edges or centres of related elements that nearly line up */
export function checkAlignment(c: Ctx, textOf: Map<Item, TextInfo>): void {
  const tol = 4 * Math.max(1, c.s)
  // a pixel apart is rounding, not a visible miss
  const lo = 1.5 * Math.max(1, c.s)
  // icons, bullets and status bar parts align optically, not by their boxes
  const small = 0.06 * Math.min(c.W, c.H)
  const groups = new Map<string, Item[]>()
  for (const it of c.items) {
    const el = it.el
    if (
      it.auto ||
      it.chrome ||
      it.turned ||
      (el.deco && (GROUND_DECO.has(el.deco) || el.deco === 'border'))
    )
      continue
    // a diagonal line's box edges are not edges a reader sees
    if (
      el.type === 'line' &&
      el.connector?.kind === 'straight' &&
      Math.min(it.box[2], it.box[3]) > 1
    )
      continue
    if (it.box[2] >= 0.9 * c.W || it.box[3] >= 0.9 * c.H) continue
    if (el.type === 'text' ? !textOf.get(it) : Math.max(it.box[2], it.box[3]) < small) continue
    const list = groups.get(it.parent) ?? []
    list.push(it)
    groups.set(it.parent, list)
  }
  const seen = new Set<string>()
  const found: { d: Omit<Draft, 'page'>; size: number }[] = []
  for (const list of groups.values()) {
    const anchors = new Map<string, Anchor[]>()
    const add = (key: string, item: Item, v: number) => {
      const a = anchors.get(key) ?? []
      a.push({ item, v })
      anchors.set(key, a)
    }
    for (const it of list) {
      const [x, y, w, h] = it.box
      const t = textOf.get(it)
      if (t) {
        const ins = t.el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
        const al = t.el.align
        // text lines up with text: glyph side bearings make text against a box optical
        if (al === 'center') add('x:text centre', it, x + w / 2)
        else if (al === 'right') add('x:text right', it, x + w - ins.r)
        else {
          add('x:text left', it, x + ins.l)
          if (al === 'justify') add('x:text right', it, x + w - ins.r)
        }
        add(`y:text-top:${r1(t.maxSize)}:${t.el.fontFamily}`, it, t.ink[1])
        continue
      }
      add('x:left', it, x)
      add('x:right', it, x + w)
      add('x:centre', it, x + w / 2)
      add('y:top', it, y)
      add('y:bottom', it, y + h)
      add('y:centre', it, y + h / 2)
    }
    for (const [key, list2] of anchors) {
      const axis = key[0] as 'x' | 'y'
      const sorted = [...list2].sort((a, b) => a.v - b.v)
      // near misses join a cluster: the anchors of one would-be line
      const root = new Map<Anchor, Anchor>(sorted.map((a) => [a, a]))
      const find = (a: Anchor): Anchor => (root.get(a) === a ? a : find(root.get(a)!))
      let near = false
      for (let i = 0; i < sorted.length; i++)
        for (let j = i + 1; j < sorted.length; j++) {
          const a = sorted[i]!
          const b = sorted[j]!
          const d = b.v - a.v
          if (d > tol) break
          // related: stacked near each other (x anchors) or side by side (y anchors)
          const [ab, bb] = [a.item.box, b.item.box]
          const gap =
            axis === 'x'
              ? Math.max(ab[1], bb[1]) - Math.min(ab[1] + ab[3], bb[1] + bb[3])
              : Math.max(ab[0], bb[0]) - Math.min(ab[0] + ab[2], bb[0] + bb[2])
          // within a quarter of a screen (a tall web page is read a screen at a time)
          if (gap > (axis === 'x' ? Math.min(c.H, c.doc.height) : c.W) * 0.25) continue
          // overlapping boxes are composed on purpose: a label on its card, a bevel, an
          // offset shadow
          const inner = intersect(ab, bb)
          if (inner[2] > 0 && inner[3] > 0) continue
          if (d >= lo) {
            // large type set a little left of smaller type, or another family beside it,
            // is optical alignment (side bearings)
            if (key === 'x:text left') {
              const ta = textOf.get(a.item)!
              const tb = textOf.get(b.item)!
              const bigLeft = ta.maxSize > tb.maxSize
              const optical =
                (bigLeft ? 0.12 * (ta.maxSize - tb.maxSize) + 1.5 : 0) +
                (ta.el.fontFamily !== tb.el.fontFamily
                  ? 0.04 * Math.max(ta.maxSize, tb.maxSize)
                  : 0)
              if (d <= optical) continue
            }
            near = true
          }
          root.set(find(b), find(a))
        }
      if (!near) continue
      const clusters = new Map<Anchor, Anchor[]>()
      for (const a of sorted) clusters.set(find(a), [...(clusters.get(find(a)) ?? []), a])
      for (const members of clusters.values()) {
        const values = members.map((m) => m.v)
        if (Math.max(...values) - Math.min(...values) < lo) continue
        // the line most of them sit on (ties: the largest element's)
        const count = (v: number) => members.filter((m) => Math.abs(m.v - v) < lo).length
        const target = [...members].sort(
          (a, b) => count(b.v) - count(a.v) || area(b.item.box) - area(a.item.box),
        )[0]!.v
        const on = members.filter((m) => Math.abs(m.v - target) < lo)
        const off = members.filter((m) => Math.abs(m.v - target) >= lo)
        const key2 =
          off
            .map((m) => m.item.el.id)
            .sort()
            .join('|') + axis
        if (seen.has(key2)) continue
        seen.add(key2)
        const u = union(members.map((m) => m.item.box))
        const v0 = Math.min(...values) - 4
        const span = Math.max(...values) - Math.min(...values) + 8
        const what = key.split(':')[1]!.replace('text-top', 'text top')
        const name = (ms: Anchor[]) =>
          ms
            .slice(0, 4)
            .map((m) => m.item.el.id)
            .join(', ') + (ms.length > 4 ? ', …' : '')
        const offsets = [...new Set(off.map((m) => r1(m.v)))]
        found.push({
          size: Math.min(...members.map((m) => area(m.item.box))),
          d: {
            check: 'misaligned',
            severity: 'warn',
            ids: [...on, ...off].map((m) => m.item.el.id),
            // a strip along the edges, across the elements
            box: axis === 'x' ? [v0, u[1], span, u[3]] : [u[0], v0, u[2], span],
            message: `${what} edges at ${axis} = ${r1(target)} (${name(on)}) and ${offsets.join(', ')} (${name(off)}): ${r1(Math.max(...off.map((m) => Math.abs(m.v - target))))} px off`,
            fix: `move ${name(off)} to ${axis} ${r1(target)} so they line up (or at least 8 px apart if not meant to)`,
            tries: [
              off.map((m) => ({
                op: 'move',
                id: m.item.el.id,
                [axis === 'x' ? 'dx' : 'dy']: target - m.v,
              })),
            ],
          },
        })
      }
    }
  }
  // the largest elements first; a page with many near misses gets the worst few
  for (const { d } of found.sort((a, b) => b.size - a.size).slice(0, MAX_MISALIGNED)) push(c, d)
}

const MAX_MISALIGNED = 6

export function checkGaps(c: Ctx): void {
  const tol = Math.max(4, 4 * c.s)
  const byParent = new Map<string, Item[]>()
  for (const it of c.items) {
    const el = it.el
    if (it.auto || el.type === 'text' || el.type === 'line' || it.turned) continue
    if (el.deco && GROUND_DECO.has(el.deco)) continue
    if (it.box[2] >= 0.9 * c.W || it.box[3] >= 0.9 * c.H) continue
    const list = byParent.get(it.parent) ?? []
    list.push(it)
    byParent.set(it.parent, list)
  }
  const kindOf = (it: Item) => `${it.el.type}:${it.el.type === 'shape' ? it.el.shapeId : ''}`
  const similar = (a: Item, b: Item) =>
    kindOf(a) === kindOf(b) &&
    Math.abs(a.box[2] - b.box[2]) <= 0.12 * Math.max(a.box[2], b.box[2]) &&
    Math.abs(a.box[3] - b.box[3]) <= 0.12 * Math.max(a.box[3], b.box[3])
  for (const list of byParent.values())
    for (const axis of ['x', 'y'] as const) {
      const main = axis === 'x' ? 0 : 1
      const cross = 1 - main
      const used = new Set<Item>()
      for (const seed of list) {
        if (used.has(seed)) continue
        const centre = (it: Item) => it.box[cross] + it.box[cross + 2] / 2
        const line = list.filter(
          (it) =>
            similar(seed, it) &&
            Math.abs(centre(it) - centre(seed)) <= Math.max(4, 0.1 * seed.box[cross + 2]),
        )
        if (line.length < 3) continue
        for (const it of line) used.add(it)
        line.sort((a, b) => a.box[main] - b.box[main])
        // another element between two of them (a bar of another size, a label) ends the run
        const between = (a: Item, b: Item) =>
          list.some(
            (o) =>
              !line.includes(o) &&
              o.box[main] >= a.box[main] + a.box[main + 2] - 1 &&
              o.box[main] + o.box[main + 2] <= b.box[main] + 1 &&
              o.box[cross] < a.box[cross] + a.box[cross + 2] &&
              a.box[cross] < o.box[cross] + o.box[cross + 2],
          )
        if (line.slice(1).some((it, i) => between(line[i]!, it))) continue
        const gaps = line
          .slice(1)
          .map((it, i) => it.box[main] - (line[i]!.box[main] + line[i]!.box[main + 2]))
        if (gaps.some((g) => g < -1 || g > (axis === 'x' ? c.W : c.H) / 2)) continue
        // a chart's bars or a pattern, not a row of cards
        if (line.length > 8) continue
        const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length
        const spread = Math.max(...gaps) - Math.min(...gaps)
        if (spread <= Math.max(tol, 0.15 * mean)) continue
        const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]!
        push(c, {
          check: 'uneven-gaps',
          severity: 'warn',
          ids: line.map((it) => it.el.id),
          box: union(line.map((it) => it.box)),
          message: `${line.length} similar items in a ${axis === 'x' ? 'row' : 'column'} have gaps of ${gaps.map((g) => Math.round(g)).join(', ')} px`,
          fix: `space them ${Math.round(median)} px apart (the arrange op with gap ${Math.round(median)} does it)`,
        })
      }
    }
}

/** the largest all-false rectangle of a grid (row-major), in cells */
function largestEmpty(grid: boolean[][]): { x: number; y: number; w: number; h: number } {
  const cols = grid[0]?.length ?? 0
  const heights = new Array<number>(cols).fill(0)
  let best = { x: 0, y: 0, w: 0, h: 0 }
  for (const [row, cells] of grid.entries()) {
    for (let i = 0; i < cols; i++) heights[i] = cells[i] ? 0 : heights[i]! + 1
    const stack: number[] = []
    for (let i = 0; i <= cols; i++) {
      const h = i < cols ? heights[i]! : 0
      while (stack.length && heights[stack.at(-1)!]! >= h) {
        const top = stack.pop()!
        const height = heights[top]!
        const left = stack.length ? stack.at(-1)! + 1 : 0
        const width = i - left
        if (width * height > best.w * best.h)
          best = { x: left, y: row - height + 1, w: width, h: height }
      }
      stack.push(i)
    }
  }
  return best
}

export function checkEmpty(c: Ctx, textOf: Map<Item, TextInfo>): void {
  if (c.page.backgroundImage?.src) return
  const content: { box: Box; ground: boolean }[] = []
  for (const it of c.items) {
    const el = it.el
    if (el.type === 'group') continue
    if (el.deco && GROUND_DECO.has(el.deco)) continue
    if (el.type === 'text') {
      const t = textOf.get(it)
      if (t) content.push({ box: t.ink, ground: false })
      continue
    }
    if (el.type === 'image' && area(it.box) >= 0.6 * c.W * c.H) return
    // a shape over most of a screen is its ground (a section's colour), a picture its content
    content.push({ box: it.box, ground: el.type === 'shape' })
  }
  // a tall web page or screen is judged a screen at a time
  const band =
    (c.kind === 'site' || c.kind === 'app') && c.H > 1.6 * Math.max(c.doc.height, 1)
      ? c.doc.height
      : c.H
  for (let top = 0; top < c.H - 1; top += band) {
    const h = Math.min(band, c.H - top)
    if (h < 0.5 * band) break
    const cell = Math.min(c.W, h) / 24
    const cols = Math.max(1, Math.round(c.W / cell))
    const rows = Math.max(1, Math.round(h / cell))
    const cw = c.W / cols
    const ch = h / rows
    const grid = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false))
    let count = 0
    for (const { box: b, ground } of content) {
      const cut = intersect(b, [0, top, c.W, h])
      if (cut[2] <= 0 || cut[3] <= 0) continue
      if (ground && area(cut) >= 0.6 * c.W * h) continue
      count++
      for (
        let r = Math.floor((cut[1] - top) / ch);
        r < Math.min(rows, Math.ceil((cut[1] + cut[3] - top) / ch));
        r++
      )
        for (
          let q = Math.floor(cut[0] / cw);
          q < Math.min(cols, Math.ceil((cut[0] + cut[2]) / cw));
          q++
        )
          grid[r]![q] = true
    }
    if (count < 3) continue
    const e = largestEmpty(grid)
    const share = (e.w * e.h) / (rows * cols)
    if (share < 0.3) continue
    const filled = grid.flat().filter(Boolean).length
    const rest = filled / Math.max(1, rows * cols - e.w * e.h)
    if (rest < 0.45) continue
    push(c, {
      check: 'empty-area',
      severity: share >= 0.45 ? 'warn' : 'info',
      ids: [],
      box: [e.x * cw, top + e.y * ch, e.w * cw, e.h * ch],
      message: `${Math.round(share * 100)} % of the ${band < c.H ? 'screen' : 'page'} is empty while the rest is ${Math.round(rest * 100)} % filled`,
      fix: 'spread the content into the empty area (larger type or pictures, more space between groups), or move it to balance the page',
    })
  }
}

/**
 * A card of a row or grid (beside a shape of its size) left with only a short heading, mostly
 * empty, or empty while its neighbours hold text (docs/spec/agent-editors.md, Design critic,
 * hollow-box): what a review leaves when it deletes facts without tidying their slots. Not
 * cards: a list's, form's or checklist's rows (boxes of a size only stacked in a column), a
 * full-width band, a chart's or table's marks and cells, a diagram's nodes (a connector or
 * arrow meets them), and a set of alike slots, swatches or day cells that all hold a label.
 */
export function checkHollow(c: Ctx, textOf: Map<Item, TextInfo>): void {
  const screen = c.W * Math.min(c.H, Math.max(c.doc.height, 1))
  const byId = new Map(c.items.map((it) => [it.el.id, it]))
  const lines = c.items.filter((o) => {
    const el = o.el
    return (
      el.type === 'line' &&
      (!!el.connector || el.deco === 'connector' || el.startCap !== 'none' || el.endCap !== 'none')
    )
  })
  const pad = 12 * c.s
  const cards: { it: Item; box: Box; words: number; parts: number; why: string }[] = []
  for (const it of c.items) {
    const el = it.el
    if (el.type !== 'shape' || it.chrome || it.turned || el.path || el.ink || el.fillImage?.src)
      continue
    if (!RECT_SHAPES.test(el.shapeId) || (el.deco && GROUND_DECO.has(el.deco))) continue
    // a chart's marks, a table's cells
    let marks = false
    for (let p: Item | undefined = it; p; p = byId.get(p.parent))
      if (p.el.role === 'chart' || p.el.role === 'table') marks = true
    if (marks) continue
    // drawn within its group: a shape taller than its group shows only the group's part
    const parent = byId.get(it.parent)
    const box = parent ? intersect(it.box, parent.box) : it.box
    const [, , w, h] = box
    if (w <= 0 || h <= 0 || w >= 0.9 * c.W) continue
    if (Math.min(w, h) < 160 * c.s || w * h < 0.02 * screen || w * h > 0.45 * screen) continue
    const filled = (fillColor(el.fill)?.a ?? 0) * it.opacity >= 0.15
    const ruled = el.strokeWidth > 0 && (parse(el.stroke)?.a ?? 0) * it.opacity >= STROKE_SEEN
    if (!filled && !ruled) continue
    // a diagram's node: a connector or an arrow meets it
    const near: Box = [box[0] - pad, box[1] - pad, w + 2 * pad, h + 2 * pad]
    if (
      lines.some(
        (l) =>
          !inside(l.box, box) && intersect(l.box, near)[2] >= 0 && intersect(l.box, near)[3] >= 0,
      )
    )
      continue
    // what it holds: anything inside it, a text or a picture mostly on it
    const held = c.items.filter(
      (o) =>
        o.order > it.order &&
        o.el.type !== 'group' &&
        (inside(o.box, box) ||
          (o.el.type !== 'shape' && area(intersect(o.box, box)) >= 0.5 * area(o.box))),
    )
    // a picture inside makes it a frame
    if (
      held.some(
        (o) =>
          (o.el.type === 'image' || (o.el.type === 'shape' && o.el.fillImage?.src)) &&
          area(o.box) >= 0.05 * w * h,
      )
    )
      continue
    const texts = held.map((o) => textOf.get(o)).filter((t) => !!t)
    const others = held.filter((o) => o.el.type !== 'text')
    const boxes = [...texts.map((t) => t.ink), ...others.map((o) => o.box)]
    // a CJK character counts as half a word
    const words = texts.reduce(
      (n, t) =>
        n +
        t.text.split(/\s+/).filter(Boolean).length +
        [...t.text].filter((ch) => CJK_RE.test(ch)).length / 2,
      0,
    )
    let why = ''
    if (boxes.length) {
      const content = intersect(union(boxes), box)
      const empty = Math.max(content[1] - box[1], box[1] + h - content[1] - content[3])
      const ink = boxes.reduce((n, b) => n + area(b), 0) / (w * h)
      // the empty part is room for three lines of its largest text at least (not a chip's or a bar's padding)
      const size = Math.max(0, ...texts.map((t) => t.maxSize))
      if (!others.length && words <= 6 && ink < 0.08)
        why = `it holds only "${quote(texts.map((t) => t.text).join(' '))}"`
      else if (empty >= 0.45 * h && empty >= 3 * size)
        why = `${Math.round((empty / h) * 100)} % of its height is empty`
    }
    cards.push({ it, box, words, parts: boxes.length, why })
  }
  const like = (a: Box, b: Box) =>
    Math.abs(a[2] - b[2]) <= 0.15 * b[2] && Math.abs(a[3] - b[3]) <= 0.15 * b[3]
  // side by side: their heights overlap by half, their widths not at all
  const beside = (a: Box, b: Box) =>
    Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]) >= 0.5 * Math.min(a[3], b[3]) &&
    Math.min(a[0] + a[2], b[0] + b[2]) <= Math.max(a[0], b[0])
  for (const card of cards) {
    // only a card of a row or grid: a lone panel, band or bar is a design's own choice, and
    // boxes of a size stacked in one column are a list's, a form's or a checklist's rows
    const row = cards.filter((o) => o !== card && like(card.box, o.box))
    if (!row.some((o) => beside(card.box, o.box))) continue
    if (!card.parts && row.some((o) => o.words))
      card.why = 'it is empty while shapes of its size hold text'
    // a set of alike slots, swatches or day cells, each with its label, is the design
    if (card.why.startsWith('it holds only') && !row.some((o) => o.words >= card.words + 4))
      continue
    if (
      !card.why ||
      cards.some(
        (o) => o !== card && o.why && o.it.order < card.it.order && inside(card.box, o.box),
      )
    )
      continue
    push(c, {
      check: 'hollow-box',
      severity: 'warn',
      ids: [card.it.el.id],
      box: card.box,
      message: `the box ${card.it.el.id} is hollow: ${card.why}`,
      fix: `shrink or remove ${card.it.el.id}, let the remaining items share the space, or enlarge its real facts (a price, a date); never fill it with invented text`,
    })
  }
}

/**
 * A template's section, or a card (`item`) beside cards that hold something, that holds no
 * text, picture, control or other content, only its shapes and lines: a band or a card left
 * behind when its content was written elsewhere or deleted (hollow-box). Only the outermost
 * is named.
 */
export function checkEmptySections(c: Ctx): void {
  const byId = new Map(c.items.map((it) => [it.el.id, it]))
  const holds = (els: CanvasElement[]): boolean =>
    els.some((el) =>
      el.type === 'group'
        ? holds(el.children)
        : el.type === 'text'
          ? !!el.text.trim()
          : el.type !== 'shape' && el.type !== 'line',
    )
  const walk = (els: CanvasElement[]) => {
    // a template scan (2026-12-11): lone empty items are a drawing's parts (map pins, nodes)
    const cards = els.some((e) => e.type === 'group' && e.role === 'item' && holds(e.children))
    for (const el of els) {
      if (el.type !== 'group' || el.hidden) continue
      const it = byId.get(el.id)
      // and small ones a diagram's nodes, calendar cells and a divider seam
      const small = !it || Math.min(it.box[2], it.box[3]) < 160 * c.s
      const slot = el.role === 'section' || (el.role === 'item' && cards)
      if (small || it.chrome || !slot || holds(el.children)) {
        walk(el.children)
        continue
      }
      const what = el.role === 'section' ? 'section' : 'card'
      push(c, {
        check: 'hollow-box',
        severity: 'warn',
        ids: [el.id],
        box: it.box,
        message: `the ${what} ${el.id} holds no content, only its shapes`,
        fix: `remove ${el.id}, or give it the content it was made for; never fill it with invented text`,
      })
    }
  }
  walk(c.page.elements)
}

/** a colour's family: neutral, or its hue in 30° steps */
function family([r, g, b]: Rgb): string {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  // greys, near-blacks and near-whites
  if (d / 255 < 0.12 || max < 40) return 'neutral'
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  return `hue ${Math.round(h / 30) % 12}`
}

export function checkFontsAndColors(c: Ctx): void {
  const families = new Set<string>()
  for (const t of c.texts) for (const f of t.families) families.add(f)
  if (families.size > 3)
    push(c, {
      check: 'fonts',
      severity: 'warn',
      ids: c.texts.map((t) => t.el.id).slice(0, 12),
      box: [0, 0, c.W, c.H],
      message: `${families.size} font families on one page: ${[...families].join(', ')}`,
      fix: 'keep to two families (one for headings, one for text), three at most',
    })
  const colors: Rgb[] = []
  const add = (v: unknown) => {
    const p = typeof v === 'string' ? parse(v) : undefined
    if (p && p.a > 0.2) colors.push(p.rgb)
  }
  const addFill = (f: Fill | undefined) => {
    if (typeof f === 'string') add(f)
    else if (f) for (const s of f.stops) add(s.color)
  }
  addFill(c.page.background)
  for (const t of c.texts) colors.push(...t.colors)
  for (const it of c.items) {
    const el = it.el
    if (el.type === 'shape') {
      if (!el.fillImage) addFill(el.fill)
      if (el.strokeWidth > 0) add(el.stroke)
    } else if (el.type === 'line') add(el.stroke)
  }
  // tints and shades of one hue are one colour; the neutrals are one
  const hues = new Map<string, Rgb>()
  for (const col of colors) hues.set(family(col), hues.get(family(col)) ?? col)
  // a spectrum, a colour scale or a chart's series: each colour is a quantity
  if (hues.size > 4 && !/^\s*palette\s*:?\s*(spectrum|data)\s*$/im.test(c.page.notes ?? ''))
    push(c, {
      check: 'colors',
      severity: hues.size > 5 ? 'warn' : 'info',
      ids: [],
      box: [0, 0, c.W, c.H],
      message: `${hues.size} colour families on one page: ${[...hues.values()].map(hex).join(', ')}`,
      fix: 'keep to a ground, a text colour, one or two accents and their tints (restyle_design maps a design onto a palette); a spectrum or a data palette whose colours each stand for a quantity is declared with the line "palette spectrum" or "palette data" in the page\'s notes (setNotes)',
    })
}

export function checkPictures(c: Ctx): void {
  const sizeOf = c.opts.pictureSize ?? pictureHeaderSize
  const k = c.kind === 'deck' ? 1920 / Math.max(c.W, c.H) : 1
  for (const it of c.items) {
    if (it.el.type !== 'image') continue
    const el = it.el as ImageElement
    // owner decision, 2026-11-09: an empty frame reads as unfinished (ai.md); a slot is meant
    if (!el.src && !el.generated && !el.equation && !el.slot)
      push(c, {
        check: 'empty-frame',
        severity: 'warn',
        ids: [el.id],
        box: it.box,
        message: 'the picture frame is empty',
        fix: 'put a real picture in it, or remove it and carry the page with type, colour or pattern (image prompts go to the user in your answer); keep it only where the user asked for a frame',
      })
    if (!el.src || el.generated || el.equation || /svg/i.test(el.src.slice(0, 40))) continue
    const size = sizeOf(el.src)
    if (!size || !(size.width > 0 && size.height > 0)) continue
    let sw = size.width
    let sh = size.height
    let scale: number
    if (el.stretch) {
      sw *= Math.max(0.01, 1 - el.stretch.l - el.stretch.r)
      sh *= Math.max(0.01, 1 - el.stretch.t - el.stretch.b)
      const distortion = Math.abs(Math.log(el.width / el.height / (sw / sh)))
      if (distortion > Math.log(1.05))
        push(c, {
          check: 'stretched',
          severity: distortion > Math.log(1.15) ? 'error' : 'warn',
          ids: [el.id],
          box: it.box,
          message: `the picture is drawn ${Math.round((Math.exp(distortion) - 1) * 100)} % out of its aspect (${Math.round(sw)}×${Math.round(sh)} source in a ${Math.round(el.width)}×${Math.round(el.height)} box)`,
          fix: `crop instead of stretching (remove the stretch crop) or make the box ${Math.round((el.height * sw) / sh)}×${Math.round(el.height)}`,
          tries: [[{ op: 'resize', id: el.id, width: (el.height * sw) / sh }]],
        })
      scale = Math.max(el.width / sw, el.height / sh)
    } else scale = Math.max(el.width / sw, el.height / sh) * Math.max(1, el.cropScale ?? 1)
    const up = scale * k
    if (up > 1.5)
      push(c, {
        check: 'upscaled',
        severity: up > 3 ? 'error' : 'warn',
        ids: [el.id],
        box: it.box,
        message: `the ${size.width}×${size.height} picture is enlarged ${up.toFixed(1)}× where it shows${k > 1 ? ' on a 1920 px wide screen' : ''}`,
        fix: `use a picture at least ${Math.ceil((size.width * up) / 1.0)} px wide, or show it smaller`,
      })
  }
}

/**
 * The ids of the pages a link on another page goes to: an element's `link {page}` (in groups
 * too) or a text run's `page:` link (docs/spec/agent-editors.md, Design critic, unlinked-page).
 */
export function linkedPages(doc: ArtboardDocument): Set<string> {
  const out = new Set<string>()
  for (const page of doc.pages) {
    const walk = (els: CanvasElement[]) => {
      for (const el of els) {
        if (!el || el.hidden) continue
        if (el.link && 'page' in el.link && el.link.page !== page.id) out.add(el.link.page)
        if (el.type === 'text')
          for (const para of el.paragraphs ?? [])
            for (const run of para.runs)
              if (run.href?.startsWith('page:') && run.href.slice(5) !== page.id)
                out.add(run.href.slice(5))
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(page.elements)
  }
  return out
}

/** a website's or app's page no other page links to: the exported site cannot reach it */
export function checkUnlinked(c: Ctx, linked: Set<string>): void {
  if (c.index === 0 || linked.has(c.page.id)) return
  const id = JSON.stringify(c.page.id)
  push(c, {
    check: 'unlinked-page',
    severity: 'warn',
    ids: [],
    box: [0, 0, c.W, c.H],
    message: `page ${c.index + 1}${c.page.name ? ` "${c.page.name}"` : ''} (${id}) is linked from no other page, so the exported ${c.kind === 'app' ? 'app' : 'site'} cannot reach it`,
    fix: `link it from the navigation in the same batch: copy a nav link with addElement, in its style beside the others, and setLink {"id": <the copy>, "link": {"page": ${id}}}; the same in the footer nav when there is one`,
  })
}

/** a website page without auto layout: the export scales it down whole on a phone */
export function checkResponsive(c: Ctx): void {
  if (c.kind !== 'site' || c.page.autoLayout || c.page.elements.length === 0) return
  push(c, {
    check: 'not-responsive',
    severity: 'info',
    ids: [],
    box: [0, 0, c.W, c.H],
    message: `page ${c.index + 1}${c.page.name ? ` "${c.page.name}"` : ''} is not responsive: on a phone the exported page is the whole design drawn small`,
    fix: `makePageResponsive {"page": ${c.index}}: its rows and columns then reflow on a phone`,
  })
}

/** a website page's form with nowhere to send and its buttons that go nowhere (trial 2026-12-11) */
export function checkDeadEnds(c: Ctx): void {
  for (const d of pageDeadEnds(c.doc, c.page)) {
    const boxes = c.items.filter((it) => d.ids.includes(it.el.id)).map((it) => it.box)
    push(c, {
      check: d.code === 'form_unsent' ? 'form-unsent' : 'cta-no-target',
      severity: 'warn',
      ids: d.ids,
      box: boxes.length ? union(boxes) : [0, 0, c.W, c.H],
      message: d.message,
      fix: d.fix,
    })
  }
}
