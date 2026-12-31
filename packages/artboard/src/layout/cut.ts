// SPDX-License-Identifier: Apache-2.0
// Responsive websites (docs/spec/responsive-web.md): the converter from a page's absolute
// layout to a flow of sections, rows, columns, boxes and canvases. Pure: it reads the page
// model only, so the catalogue report can run it without a browser.
import { hostedWidth } from '@gladoffice/fonts/hosted'
import type { CanvasElement, Page } from '../types'

export interface RBox {
  x: number
  y: number
  w: number
  h: number
}

/** an element riding on another (its host), placed in its host's box */
export interface Floater {
  id: string
  box: RBox
}

export type RNode =
  | { kind: 'leaf'; id: string; box: RBox; text: boolean; floaters: Floater[] }
  | { kind: 'rows'; box: RBox; children: RNode[] }
  | { kind: 'cols'; box: RBox; children: RNode[] }
  /** a shape or picture with content inside it (a card, a button) */
  | {
      kind: 'box'
      id: string
      box: RBox
      inner: RNode
      floaters: Floater[]
      /** the shape or picture lies behind part of the content (not under all of it): placed
       * in the box by proportion, not stretched over it */
      behind?: RBox
    }
  /** a group laid out inside its own node */
  | { kind: 'group'; id: string; box: RBox; inner: RNode; floaters: Floater[] }
  /** overlapping art kept absolute, scaled as one picture */
  | { kind: 'canvas'; box: RBox; ids: string[] }

export interface RSection {
  /** the `role: section` group it is, if any */
  id?: string
  box: RBox
  /** page px of empty page above it (after the previous section) */
  gap: number
  /** stretched behind the section */
  ground: string[]
  /** decoration behind the content, placed in the section's box */
  backdrop: Floater[]
  content: RNode | null
  /** the topbar: two or more linked nav texts near the top */
  nav: boolean
}

export interface RPage {
  width: number
  height: number
  sections: RSection[]
  /** reading texts left inside a canvas (none: the page converts cleanly) */
  stuck: string[]
  /** art running down most of the page (a picture strip along an edge): behind every section */
  art: Floater[]
  /** section groups split into their bands: the id of each, and the band that stands for it */
  replaced: Record<string, string>
  /** the same split groups and all their bands, in order */
  split: Record<string, string[]>
}

/** overlaps up to this (page px) are not overlaps; containment is within it */
const TOL = 4

/** the texts a reader reads; inside a canvas they shrink with it */
const READING = new Set([
  'title',
  'heading',
  'subtitle',
  'body',
  'list',
  'quote',
  'cta',
  'nav',
  'eyebrow',
  'stat',
  'caption',
  'price',
  'contact',
])

interface Item {
  el: CanvasElement
  box: RBox
  /** already laid out (a chart kept whole) */
  fixed?: RNode
}

const right = (b: RBox) => b.x + b.w
const bottom = (b: RBox) => b.y + b.h

/**
 * Turned enough to matter for layout: a tilt of 3° or less (a card set slightly askew) is
 * laid out as if straight and keeps its tilt as it is drawn.
 */
export function tilted(el: CanvasElement): boolean {
  const r = ((((el.rotation || 0) % 360) + 540) % 360) - 180
  return Math.abs(r) > 3
}

/** the axis-aligned box of an element at offset (dx, dy), rotated by its own rotation */
/**
 * A shape drawn by its own path (`path`, in its 0 0 100 100 box) covers only the path's
 * extent: a chart's line over a page-sized box is where its line is.
 */
function pathBox(el: CanvasElement, x: number, y: number): RBox | null {
  const d = el.type === 'shape' ? (el as { path?: string }).path : undefined
  if (!d || el.rotation) return null
  const n = (d.match(/-?\d*\.?\d+(e-?\d+)?/g) ?? []).map(Number)
  if (n.length < 4) return null
  const xs = n.filter((_, i) => i % 2 === 0)
  const ys = n.filter((_, i) => i % 2 === 1)
  const pad = 4
  const x0 = x + (Math.max(0, Math.min(...xs)) / 100) * el.width - pad
  const x1 = x + (Math.min(100, Math.max(...xs)) / 100) * el.width + pad
  const y0 = y + (Math.max(0, Math.min(...ys)) / 100) * el.height - pad
  const y1 = y + (Math.min(100, Math.max(...ys)) / 100) * el.height + pad
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
}

function boxOf(el: CanvasElement, dx: number, dy: number): RBox {
  const x = el.x + dx
  const y = el.y + dy
  const drawn = pathBox(el, x, y)
  if (drawn) return drawn
  const r = (((el.rotation || 0) % 180) + 180) % 180
  if (!r || !tilted(el)) return { x, y, w: el.width, h: el.height }
  const a = (r * Math.PI) / 180
  const w = Math.abs(el.width * Math.cos(a)) + Math.abs(el.height * Math.sin(a))
  const h = Math.abs(el.width * Math.sin(a)) + Math.abs(el.height * Math.cos(a))
  return { x: x + el.width / 2 - w / 2, y: y + el.height / 2 - h / 2, w, h }
}

/** a text's lines at a width and size, estimated (average glyph widths, CJK square; Arabic
 *  comes from a fallback font, which has no width) */
export function lineWidths(el: Extract<CanvasElement, { type: 'text' }>, size: number): number[] {
  const half = (0.5 * size * hostedWidth(el.fontFamily, el.fontStretch)) / 100
  const advance = (ch: string) =>
    /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch)
      ? size
      : /[\u0600-\u06ff]/.test(ch)
        ? 0.5 * size
        : half
  return el.text.split('\n').map((par) => {
    let w = 0
    for (const ch of par) w += advance(ch) + (el.letterSpacing || 0)
    return w
  })
}

/** a text box's height at a width, estimated: what the converter measures with outside a browser */
export function estimateTextHeight(
  el: Extract<CanvasElement, { type: 'text' }>,
  width: number,
  size = el.fontSize || 16,
): number {
  const lines = lineWidths(el, size).reduce(
    (a, w) => a + Math.max(1, Math.ceil(w / Math.max(1, width - 8))),
    0,
  )
  return lines * size * (el.lineHeight || 1.2)
}

/**
 * The part of a text box its lines fill (an estimate), so a box drawn taller than its text
 * does not overlap the next one.
 */
function inkBox(el: CanvasElement, box: RBox): RBox {
  if (el.type !== 'text' || tilted(el) || el.vertical) return box
  const size = el.fontSize || 16
  const widths = lineWidths(el, size)
  const lines = widths.reduce(
    (a, w) => a + Math.max(1, Math.ceil(w / Math.max(1, el.width - 8))),
    0,
  )
  const widest = Math.max(0, ...widths)
  // one line narrower than its box: the box's ink is where its alignment puts it
  let x = box.x
  let wide = box.w
  if (lines === 1 && widest + 0.5 * size < box.w) {
    wide = widest + 0.5 * size
    x =
      el.align === 'center'
        ? box.x + (box.w - wide) / 2
        : el.align === 'right'
          ? box.x + box.w - wide
          : box.x
  }
  const h = Math.min(box.h, estimateTextHeight(el, el.width, size))
  const y =
    el.verticalAlign === 'middle'
      ? box.y + (box.h - h) / 2
      : el.verticalAlign === 'bottom'
        ? box.y + box.h - h
        : box.y
  return { x, y, w: wide, h }
}

function union(boxes: RBox[]): RBox {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map(right)) - x, h: Math.max(...boxes.map(bottom)) - y }
}

function overlap(a: RBox, b: RBox): number {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x)
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y)
  return w > TOL && h > TOL ? w * h : 0
}

/** inside it within TOL, or nine tenths of it inside (a label a little larger than its button) */
const contains = (outer: RBox, inner: RBox) =>
  (inner.x >= outer.x - TOL &&
    inner.y >= outer.y - TOL &&
    right(inner) <= right(outer) + TOL &&
    bottom(inner) <= bottom(outer) + TOL) ||
  overlap(outer, inner) >= 0.9 * inner.w * inner.h

const isText = (el: CanvasElement) => el.type === 'text'

/** an item's element ids: a chart kept whole stands for all of its members */
const idsOf = (i: Item): string[] => (i.fixed?.kind === 'canvas' ? i.fixed.ids : [i.el.id])

/** content is what a reader needs: text, anything with a role, a group holding content */
function isContent(el: CanvasElement): boolean {
  if (el.type === 'group') return !!el.role || el.children.some(isContent)
  if (isText(el) || el.type === 'table' || el.type === 'chart' || el.type === 'media') return true
  return !!el.role && !el.deco
}

function readingTexts(el: CanvasElement, out: string[]): string[] {
  if (el.type === 'group') for (const c of el.children) readingTexts(c, out)
  else if (isText(el) && (!el.role || READING.has(el.role)) && el.text.trim()) out.push(el.id)
  return out
}

/** the widest gap across `axis` between the items' extents, and where it cuts */
function widestGap(
  items: Item[],
  axis: 'x' | 'y',
  soft = false,
): { size: number; before: Item[]; after: Item[] } | null {
  const start = (b: RBox) => (axis === 'x' ? b.x : b.y)
  const end = (b: RBox) => (axis === 'x' ? right(b) : bottom(b))
  const sorted = [...items].sort((a, b) => start(a.box) - start(b.box) || end(a.box) - end(b.box))
  let reach = end(sorted[0]!.box)
  let last = sorted[0]!
  let best: { size: number; at: number } | null = null
  for (let i = 1; i < sorted.length; i++) {
    const it = sorted[i]!
    const b = it.box
    const s = start(b)
    // rows that share a border (a list's rules) overlap by a few percent of their size
    let tol = Math.max(TOL, 0.12 * Math.min(end(b) - s, end(last.box) - start(last.box)))
    // soft: text set partly over art (a title over the edge of a picture) may overlap it by
    // up to a third of the text's own extent; the layout keeps the overlap as a negative margin
    if (soft && isText(it.el) !== isText(last.el) && !(it.fixed || last.fixed)) {
      const t = isText(it.el) ? b : last.box
      tol = Math.max(tol, 0.35 * (end(t) - start(t)))
    }
    if (s >= reach - tol && (!best || s - reach > best.size)) best = { size: s - reach, at: i }
    if (end(b) >= reach) last = it
    reach = Math.max(reach, end(b))
  }
  return best
    ? { size: best.size, before: sorted.slice(0, best.at), after: sorted.slice(best.at) }
    : null
}

/** the x extent of a centred or right-aligned text's own box: its ink can be narrower than the box */
function drawnSpan(it: Item): [number, number] {
  const el = it.el
  // a start-aligned text's ink begins where its box does: it already sits in the first column
  if (
    el.type !== 'text' ||
    tilted(el) ||
    el.vertical ||
    el.width <= it.box.w ||
    (el.align !== 'center' && el.align !== 'right')
  )
    return [it.box.x, right(it.box)]
  const x =
    el.align === 'center' ? it.box.x + it.box.w / 2 - el.width / 2 : right(it.box) - el.width
  return [x, x + el.width]
}

/** a column cut under a text above or below columns whose own box spans them all (a heading over the columns) */
function splitsBox(g: { before: Item[]; after: Item[] }): boolean {
  const all = [...g.before, ...g.after]
  return all.some((i) => {
    const [a, b] = drawnSpan(i)
    if (b - a <= i.box.w) return false
    const rest = all.filter((o) => o !== i)
    // above or below all of them, and they are columns of their own
    const apart =
      bottom(i.box) <= Math.min(...rest.map((o) => o.box.y)) + TOL ||
      i.box.y >= Math.max(...rest.map((o) => bottom(o.box))) - TOL
    return (
      apart &&
      a <= Math.min(...rest.map((o) => o.box.x)) + TOL &&
      b >= Math.max(...rest.map((o) => right(o.box))) - TOL &&
      rest.length > 1 &&
      !!widestGap(rest, 'x')
    )
  })
}

/** nested nodes of the same direction become one */
function flat(kind: 'rows' | 'cols', parts: RNode[]): RNode {
  const children = parts.flatMap((p) => (p.kind === kind ? p.children : [p]))
  return { kind, box: union(children.map((c) => c.box)), children }
}

interface CutOptions {
  rtl?: boolean
}

/**
 * Lays out content items (page coordinates): the widest gap first, across either axis
 * (rows win ties), so a grid of cards becomes cards before it becomes rows of their parts.
 * Columns are in reading order: right to left on an rtl page.
 */
function cut(items: Item[], opts: CutOptions, stuck: string[]): RNode {
  if (items.length === 1) return single(items[0]!, opts, stuck)
  const gy = widestGap(items, 'y')
  let gx = widestGap(items, 'x')
  // a one-line text narrower than its box (a centred heading over a row of columns) sits in
  // one column by its ink, but its box spans all the columns: it is a row of its own above them
  if (gy && gx && splitsBox(gx)) gx = null
  if (gy && (!gx || gy.size >= gx.size))
    return flat('rows', [cut(gy.before, opts, stuck), cut(gy.after, opts, stuck)])
  if (gx) {
    const [a, b] = opts.rtl ? [gx.after, gx.before] : [gx.before, gx.after]
    return flat('cols', [cut(a, opts, stuck), cut(b, opts, stuck)])
  }
  // texts whose boxes overlap (boxes drawn taller than their lines) stack in reading order
  if (items.every((i) => isText(i.el) && !tilted(i.el)))
    return flat(
      'rows',
      [...items]
        .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
        .map((i) => single(i, opts, stuck)),
    )
  // layers of one picture (a picture and its frame or mask pieces, one box): one picture
  const same = (a: RBox, b: RBox) =>
    Math.abs(a.x - b.x) <= 2 &&
    Math.abs(a.y - b.y) <= 2 &&
    Math.abs(a.w - b.w) <= 2 &&
    Math.abs(a.h - b.h) <= 2
  if (items.every((i) => !isText(i.el) && same(i.box, items[0]!.box)))
    return { kind: 'canvas', box: union(items.map((i) => i.box)), ids: items.flatMap(idsOf) }
  // nothing cuts: a shape or picture holding all the others is a box
  const host = items.find(
    (h) =>
      !h.fixed &&
      (h.el.type === 'shape' || h.el.type === 'image') &&
      items.every((o) => o === h || contains(h.box, o.box)),
  )
  if (host) {
    const rest = items.filter((o) => o !== host)
    return {
      kind: 'box',
      id: host.el.id,
      box: host.box,
      inner: cut(rest, opts, stuck),
      floaters: [],
    }
  }
  // text partly over art: cut where the overlap is shallow, rows first
  const sy = widestGap(items, 'y', true)
  const sx = widestGap(items, 'x', true)
  if (sy && (!sx || sy.size >= sx.size))
    return flat('rows', [cut(sy.before, opts, stuck), cut(sy.after, opts, stuck)])
  if (sx) {
    const [a, b] = opts.rtl ? [sx.after, sx.before] : [sx.before, sx.after]
    return flat('cols', [cut(a, opts, stuck), cut(b, opts, stuck)])
  }
  // a shape or picture behind part of the text (a panel under a title, a picture under a
  // button): taken out as a layer behind the rest, when the rest then cuts without leaving
  // text in art (up to three layers, largest first)
  if (items.some((i) => readingTexts(i.el, []).length)) {
    const layers = items
      // turned pieces stay with their text (a sticker and its label): no layers of them
      .filter((i) => !isText(i.el) && !i.fixed && i.el.type !== 'group' && !tilted(i.el))
      .sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)
      .slice(0, 3)
    for (let k = 1; k <= layers.length; k++) {
      const out = layers.slice(0, k)
      const rest = items.filter((i) => !out.includes(i))
      if (!rest.length) break
      const tmp: string[] = []
      const inner = rest.length === 1 ? single(rest[0]!, opts, tmp) : cut(rest, opts, tmp)
      if (tmp.length) continue
      let node = inner
      for (const l of [...out].reverse()) {
        const box = union([node.box, l.box])
        node = { kind: 'box', id: l.el.id, box, inner: node, floaters: [], behind: l.box }
      }
      return node
    }
  }
  for (const it of items) readingTexts(it.el, stuck)
  return { kind: 'canvas', box: union(items.map((i) => i.box)), ids: items.flatMap(idsOf) }
}

function single(it: Item, opts: CutOptions, stuck: string[]): RNode {
  if (it.fixed) return it.fixed
  const el = it.el
  // a hive stays whole: the CSS export lays it out (auto-layout.md, Honeycomb)
  if (el.type === 'group' && el.children.length && !el.honeycomb) {
    // a drawing (a chart, a diagram, an icon drawn from parts) stays one picture
    const drawing = el.children.filter((c) => c.deco === 'drawing' || c.type === 'line').length
    if (tilted(el) || drawing >= Math.max(2, el.children.length / 2)) {
      readingTexts(el, stuck)
      return { kind: 'canvas', box: it.box, ids: [el.id] }
    }
    const inner = layoutItems(
      el.children
        .filter((c) => !c.hidden)
        .map((c) => ({ el: c, box: inkBox(c, boxOf(c, it.box.x, it.box.y)) })),
      opts,
      stuck,
    )
    return { kind: 'group', id: el.id, box: it.box, inner: inner.node, floaters: inner.floaters }
  }
  return { kind: 'leaf', id: el.id, box: it.box, text: isText(el), floaters: [] }
}

/** a chart's line: a path shape or a line with the chart role, or a drawing part */
const isPlot = (el: CanvasElement) =>
  (el.type === 'line' || (el.type === 'shape' && !!(el as { path?: string }).path)) &&
  (el.role === 'chart' || el.deco === 'drawing')

/**
 * A chart drawn from parts (a line or path over points, ticks and labels) stays one
 * self-scaling picture (docs/spec/auto-layout.md, Converter): every item reaching into the
 * plot's box (widened by 48 px for axis labels) joins it, except long running text.
 */
function chartClusters(items: Item[], stuck: string[]): Item[] {
  const used = new Set<Item>()
  const out: Item[] = []
  for (const plot of items.filter((i) => isPlot(i.el))) {
    if (used.has(plot)) continue
    const zone = { x: plot.box.x - 48, y: plot.box.y - 32, w: plot.box.w + 96, h: plot.box.h + 64 }
    const near = items.filter(
      (i) =>
        i !== plot &&
        !used.has(i) &&
        overlap(zone, {
          x: i.box.x - TOL,
          y: i.box.y - TOL,
          w: i.box.w + 2 * TOL,
          h: i.box.h + 2 * TOL,
        }) > 0 &&
        i.box.w * i.box.h <= plot.box.w * plot.box.h &&
        !(i.box.w >= 0.9 * plot.box.w + 96 && i.box.h >= plot.box.h) &&
        !(
          i.el.type === 'text' &&
          (i.el.text.length > 30 ||
            ['title', 'heading', 'subtitle', 'body'].includes(i.el.role ?? ''))
        ),
    )
    if (near.length < 2) continue
    const members = [plot, ...near]
    members.forEach((m) => used.add(m))
    const box = union(members.map((m) => m.box))
    for (const m of members) readingTexts(m.el, stuck)
    out.push({ el: plot.el, box, fixed: { kind: 'canvas', box, ids: members.map((m) => m.el.id) } })
  }
  return [...out, ...items.filter((i) => !used.has(i))]
}

/**
 * Content and decoration of one container: decoration over one content element rides on
 * it; decoration over several, or not inside the one it covers, goes behind (`backdrop`).
 */
function layoutItems(
  all: Item[],
  opts: CutOptions,
  stuck: string[],
): { node: RNode; floaters: Floater[] } {
  // charts first, with their grid lines and ticks, before decoration is sorted out
  const items = chartClusters(all, stuck)
  const content = items.filter((i) => i.fixed || isContent(i.el))
  const deco = items.filter((i) => !i.fixed && !isContent(i.el))
  const flow: Item[] = [...content]
  const rides = new Map<Item, Item[]>()
  const behind: Floater[] = []
  const area = union(items.map((i) => i.box))
  for (const d of deco) {
    // a rule or a hairline counts as touching what it crosses
    const fat = { x: d.box.x - TOL, y: d.box.y - TOL, w: d.box.w + 2 * TOL, h: d.box.h + 2 * TOL }
    const hits = content.filter(
      (c) => overlap(c.box, Math.min(d.box.w, d.box.h) > 2 * TOL ? d.box : fat) > 0,
    )
    // a card or a frame: everything it covers is inside it, so it is a box in the flow
    if (!hits.length || hits.every((c) => contains(d.box, c.box))) {
      flow.push(d)
      continue
    }
    if (hits.length === 1 && d.box.w * d.box.h < 0.25 * area.w * area.h) {
      const list = rides.get(hits[0]!) ?? []
      list.push(d)
      rides.set(hits[0]!, list)
    } else behind.push({ id: d.el.id, box: d.box })
  }
  const node = flow.length
    ? cut(flow, opts, stuck)
    : ({ kind: 'canvas', box: area, ids: [] } as RNode)
  // put each rider on its host's node
  if (rides.size) {
    const hostOf = new Map<string, Floater[]>()
    for (const [host, list] of rides)
      hostOf.set(
        host.el.id,
        list.map((d) => ({ id: d.el.id, box: d.box })),
      )
    const placed = new Set<string>()
    const visit = (n: RNode) => {
      if (n.kind === 'leaf' || n.kind === 'box' || n.kind === 'group') {
        const f = hostOf.get(n.id)
        if (f) {
          n.floaters.push(...f)
          placed.add(n.id)
        }
      }
      if (n.kind === 'rows' || n.kind === 'cols') n.children.forEach(visit)
      if (n.kind === 'box' || n.kind === 'group') visit(n.inner)
      if (n.kind === 'canvas')
        for (const id of [...n.ids])
          if (hostOf.has(id)) {
            n.ids.push(...hostOf.get(id)!.map((f) => f.id))
            placed.add(id)
          }
    }
    visit(node)
    // a rider whose host found no node of its own goes behind, never lost
    for (const [id, f] of hostOf) if (!placed.has(id)) behind.push(...f)
  }
  return { node, floaters: behind }
}

/** a `role: section` group as wide as most of the page (a small one is just a group) */
const isSection = (el: CanvasElement, W: number) =>
  el.type === 'group' && el.role === 'section' && el.width >= 0.6 * W

/**
 * One container's children (coordinates relative to it) cut into flow: what a group gets
 * when auto layout is turned on for it alone (`convertGroup`).
 */
export function cutChildren(
  children: CanvasElement[],
  opts: CutOptions = {},
): { node: RNode; floaters: Floater[]; stuck: string[] } {
  const stuck: string[] = []
  const items = children
    .filter((c) => !c.hidden)
    .map((c) => ({ el: c, box: inkBox(c, boxOf(c, 0, 0)) }))
  const { node, floaters } = layoutItems(items, opts, stuck)
  return { node, floaters, stuck }
}

/** the page cut into sections: `role: section` groups, and bands where nothing crosses */
function sectionsOf(
  page: Page,
  W: number,
  H: number,
  art: Floater[] = [],
  replaced: Record<string, string> = {},
  split: Record<string, string[]> = {},
): { box: RBox; items: Item[]; id?: string }[] {
  // a section made of full-width bands (groups of their own) is those bands
  const bandIds = new Set<string>()
  const shown: CanvasElement[] = []
  for (const e of page.elements) {
    if (e.hidden) continue
    const parts =
      isSection(e, W) && e.type === 'group' && !tilted(e)
        ? e.children.filter(
            (c) => c.type === 'group' && !c.hidden && c.width >= 0.9 * W && c.height >= 200,
          )
        : []
    if (parts.length < 2 || e.type !== 'group') {
      shown.push(e)
      continue
    }
    for (const c of parts) bandIds.add(c.id)
    // a link to the split group now goes to its first band
    replaced[e.id] = parts[0]!.id
    split[e.id] = parts.map((c) => c.id)
    for (const c of e.children)
      if (!c.hidden) shown.push({ ...c, x: c.x + e.x, y: c.y + e.y } as CanvasElement)
  }
  const isBand = (e: CanvasElement) => isSection(e, W) || bandIds.has(e.id)
  const groups = shown.filter(isBand).map((g) => ({
    id: g.id,
    box: boxOf(g, 0, 0),
    items: (g as Extract<CanvasElement, { type: 'group' }>).children
      .filter((c) => !c.hidden)
      .map((c) => ({ el: c, box: inkBox(c, boxOf(c, g.x, g.y)) })),
  }))
  // page-tall art (not text) is the page's own: it joins no section (a page-wide ground drawn
  // first would cover every section above the one around its middle)
  const tall = (i: Item) => !isText(i.el) && i.box.h > 0.6 * H && H > 1800
  const loose: Item[] = []
  for (const el of shown) {
    if (isBand(el)) continue
    const box = inkBox(el, boxOf(el, 0, 0))
    const mid = box.y + box.h / 2
    const home = groups.find((g) => g.box.y <= mid && bottom(g.box) >= mid)
    if (home && !tall({ el, box })) home.items.push({ el, box })
    else loose.push({ el, box })
  }
  // bands: merged vertical extents of what is left (page-tall art does not join bands)
  const bands: { box: RBox; items: Item[] }[] = []
  for (const it of [...loose].filter((i) => !tall(i)).sort((a, b) => a.box.y - b.box.y)) {
    const last = bands[bands.length - 1]
    if (last && it.box.y < bottom(last.box) - TOL) {
      last.items.push(it)
      last.box = union([last.box, it.box])
    } else bands.push({ box: { ...it.box }, items: [it] })
  }
  // a band is a section when it has a ground of its own; bands of loose content between
  // grounds are one section (their gaps are rows)
  const grounded = (b: { box: RBox; items: Item[] }) =>
    b.items.some((i) => !isText(i.el) && i.box.w >= 0.9 * W && i.box.h >= 0.7 * b.box.h)
  for (let i = bands.length - 1; i > 0; i--) {
    const a = bands[i - 1]!
    const b = bands[i]!
    if (grounded(a) || grounded(b)) continue
    a.items.push(...b.items)
    a.box = union([a.box, b.box])
    bands.splice(i, 1)
  }
  const all = [...groups, ...bands]
  // page-tall art (not text) runs behind the sections: the page's own
  art.push(...loose.filter(tall).map((it) => ({ id: it.el.id, box: it.box })))
  for (const s of all) {
    // a section reaches over the loose art that joined it (its ground above and below it)
    const u = union([s.box, ...s.items.filter((i) => !tall(i)).map((i) => i.box)])
    s.box = { x: 0, y: u.y, w: W, h: u.h }
  }
  // sections over one another (a header over the hero's ground) are one section: the later
  // section group joins the first as a group of its content
  const sorted = all.sort((a, b) => a.box.y - b.box.y)
  const out: typeof sorted = []
  for (const s of sorted) {
    const prev = out[out.length - 1]
    if (prev && s.box.y < bottom(prev.box) - TOL) {
      const own = 'id' in s && s.id ? shown.find((e) => e.id === s.id) : undefined
      if (own) {
        prev.items.push({ el: own, box: boxOf(own, 0, 0) })
        // loose art that joined it stays loose in the merged section
        const kids = new Set(own.type === 'group' ? own.children.map((c) => c.id) : [])
        prev.items.push(...s.items.filter((i) => !kids.has(i.el.id)))
      } else prev.items.push(...s.items)
      prev.box = union([prev.box, s.box])
      continue
    }
    out.push(s)
  }
  return out
}

/**
 * The page as sections of flow (docs/spec/responsive-web.md, Converting absolute layout to
 * flow). `width` is the design's width; `rtl` reverses columns into reading order.
 */
export function responsiveLayout(
  page: Page,
  width: number,
  height: number,
  opts: CutOptions = {},
): RPage {
  const stuck: string[] = []
  const sections: RSection[] = []
  let prevBottom = 0
  const art: Floater[] = []
  const replaced: Record<string, string> = {}
  const split: Record<string, string[]> = {}
  for (const s of sectionsOf(page, width, height, art, replaced, split)) {
    const ground: string[] = []
    const rest: Item[] = []
    for (const it of s.items) {
      const covers = it.box.w >= 0.9 * width && it.box.h >= 0.7 * s.box.h
      if (covers && !isText(it.el) && it.el.type !== 'group') ground.push(it.el.id)
      else rest.push(it)
    }
    const laid = rest.length ? layoutItems(rest, opts, stuck) : null
    const navs = rest.filter(
      (i) => i.el.type === 'text' && i.el.role === 'nav' && i.el.link && i.box.y < 220,
    )
    const navIn = (n: CanvasElement): number =>
      n.type === 'group'
        ? n.children.reduce((a, c) => a + navIn(c), 0)
        : n.type === 'text' && n.role === 'nav' && n.link
          ? 1
          : 0
    const navCount =
      navs.length + rest.filter((i) => i.el.type === 'group').reduce((a, i) => a + navIn(i.el), 0)
    sections.push({
      ...(s.id ? { id: s.id } : {}),
      box: s.box,
      gap: Math.max(0, s.box.y - prevBottom),
      ground,
      backdrop: laid?.floaters ?? [],
      content: laid?.node ?? null,
      nav: s.box.y < 220 && navCount >= 2,
    })
    prevBottom = Math.max(prevBottom, bottom(s.box))
  }
  return { width, height, sections, stuck, art, replaced, split }
}
