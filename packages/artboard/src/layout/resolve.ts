// SPDX-License-Identifier: Apache-2.0
// The layout engine (docs/spec/auto-layout.md, Layout engine): auto layout, sizing,
// constraints and breakpoint overrides resolved into boxes at a viewport width. Pure: the
// editor canvas draws these boxes; the CSS export emits the same rules as flexbox.
import type {
  AutoLayout,
  CanvasElement,
  GroupElement,
  Insets,
  LayoutChild,
  Page,
  TextElement,
} from '../types'
import {
  APP,
  breakpointAt,
  effectiveElement,
  effectivePage,
  fontSizeAt,
  overrideAt,
  softText,
  type LayoutKind,
  type Width,
} from './breakpoints'
import { physicalSides } from './direction'

export interface Resolved {
  /** page px at this width */
  x: number
  y: number
  width: number
  height: number
  hidden: boolean
  /** scaleContent groups and their content: the factor the content is drawn at */
  scale: number
  /** a group collapsed into a menu button at this width (its children are hidden) */
  menu?: true
}

/** a text box's height at a width and font size */
export type MeasureText = (el: TextElement, width: number, fontSize: number) => number

interface ResolveOptions {
  /** the design's width (the stored geometry's page width); absent: `width` */
  designWidth?: number
  /** right to left: rows run from the right */
  rtl?: boolean
  /** an app screen (docs/spec/auto-layout.md, Apps): its own breakpoints, no fluid range */
  kind?: LayoutKind
  /** apps: the viewport's height (absent: `designHeight`); a shorter screen grows to it, its
   * bottom bar at the bottom */
  viewportHeight?: number
  /** the stored design's height, for a page without its own (`doc.height`) */
  designHeight?: number
}

const NO: Insets = { t: 0, r: 0, b: 0, l: 0 }

interface Ctx {
  bp: Width
  /** the viewport and design widths (fluid display type) */
  width: number
  kind?: LayoutKind
  viewportHeight?: number
  designWidth: number
  measure: MeasureText
  rtl: boolean
  boxes: Map<string, Resolved>
  /**
   * each group's stored (desktop) size: the box its absolute children's constraints are
   * measured from at every width, as the CSS export does (a size override at a breakpoint
   * is not their design box)
   */
  design?: Map<string, { w: number; h: number }>
  /**
   * heights already worked out in this layout, by id and width: a hugging group is measured
   * before it is placed, and placing it measures its children again, at every depth
   */
  heights?: Map<string, number>
}

const sizing = (
  el: CanvasElement,
): Required<Pick<LayoutChild, 'width' | 'height'>> & LayoutChild => ({
  ...el.layout,
  width: el.layout?.width ?? 'fixed',
  height: el.layout?.height ?? (el.type === 'text' ? 'hug' : 'fixed'),
})

const clampW = (w: number, l: LayoutChild) =>
  Math.max(l.minWidth ?? 0, Math.min(l.maxWidth ?? Infinity, w))

/**
 * Fill widths in a row line, as CSS flex resolves them: share `free` by grow, clamp, keep the
 * boxes the clamps moved (the max-clamped when the clamps took space back, else the
 * min-clamped) and share what is left among the rest, until no clamp moves a box. One pass
 * left a fill at grow 1 beside a capped grow of 470 a pixel wide (auto-layout.md, step 5).
 */
function shareFill(fills: LayoutChild[], free: number, base?: number[]): number[] {
  const size: (number | undefined)[] = fills.map(() => undefined)
  for (;;) {
    const open = fills.flatMap((_, i) => (size[i] === undefined ? [i] : []))
    if (!open.length) break
    const from = (i: number) => base?.[i] ?? 0
    const left = Math.max(0, free - size.reduce<number>((a, w, i) => a + (w ?? from(i)), 0))
    const sum = open.reduce((a, i) => a + (fills[i].grow ?? 1), 0)
    // CSS: shares that add up to less than 1 leave the rest free
    const grow = base ? Math.max(1, sum) : sum
    const want = open.map((i) => from(i) + (grow ? (left * (fills[i].grow ?? 1)) / grow : 0))
    const got = open.map((i, k) => clampW(want[k], fills[i]))
    const moved = got.reduce((a, w, k) => a + w - want[k], 0)
    const keep = (k: number) =>
      Math.abs(moved) < 1e-9 ? true : moved < 0 ? got[k] < want[k] : got[k] > want[k]
    open.forEach((i, k) => {
      if (keep(k)) size[i] = got[k]
    })
  }
  return size as number[]
}

function hide(el: CanvasElement, ctx: Ctx) {
  ctx.boxes.set(el.id, { x: 0, y: 0, width: 0, height: 0, hidden: true, scale: 1 })
  if (el.type === 'group') for (const c of el.children) hide(c, ctx)
}

const isHidden = (el: CanvasElement, ctx: Ctx) =>
  ctx.bp === 'desktop' ? !!el.hidden : (overrideAt(el.responsive, ctx.bp).hidden ?? !!el.hidden)

/** the elements an accordion being laid out keeps closed (its answers), at any depth */
let closedIds: Set<string> = new Set()

/**
 * A stack's heading-and-text pairs: a heading with what follows it up to the next, or a
 * group (a FAQ card) holding a heading and its answer.
 */
export function accordionPairs(
  children: CanvasElement[],
): { head: CanvasElement; body: CanvasElement[] }[] {
  const isHead = (c: CanvasElement) =>
    c.type === 'text' &&
    (c.role === 'heading' || c.role === 'subtitle' || (!c.role && c.fontWeight >= 600))
  const out: { head: CanvasElement; body: CanvasElement[] }[] = []
  for (const c of children) {
    if (c.layout?.absolute) continue
    if (isHead(c)) out.push({ head: c, body: [] })
    else if (c.type === 'group') {
      // a card: its heading (at any depth of its own stack) and the rest of its content
      const flat: CanvasElement[] = []
      const walk = (els: CanvasElement[]) => {
        for (const e of els) {
          if (e.layout?.absolute || e.type === 'line') continue
          if (e.type === 'group' && e.autoLayout) walk(e.children)
          else flat.push(e)
        }
      }
      walk(c.children)
      const heads = flat.filter(isHead)
      if (heads.length === 1 && flat.length > 1)
        out.push({ head: heads[0]!, body: flat.filter((e) => e !== heads[0]) })
      else if (out.length) out[out.length - 1]!.body.push(c)
    } else if (out.length) out[out.length - 1]!.body.push(c)
  }
  return out
}

/** a menu button's size (docs/spec/auto-layout.md, Nav) */
const MENU_BUTTON = 44

/**
 * The width an element takes before fill shares: fixed, its stored width; hug, its
 * content's — a collapsed group is its menu button, a row the sum of its children, a
 * column the widest — and otherwise (text) its stored width.
 */
function naturalWidth(el: CanvasElement, ctx: Ctx): number {
  if (sizing(el).width !== 'hug' || el.type !== 'group') return el.width
  if (ctx.bp !== 'desktop' && overrideAt(el.responsive, ctx.bp).collapse) return MENU_BUTTON
  const al = el.autoLayout
  if (!al) return el.width
  const kids = el.children
    .filter((c) => !isHidden(c, ctx) && !c.layout?.absolute)
    .map((c) => effectiveElement(c, ctx.bp))
  const outer = (c: CanvasElement) =>
    naturalWidth(c, ctx) + (c.layout?.margin?.l ?? 0) + (c.layout?.margin?.r ?? 0)
  const inner =
    al.direction === 'row'
      ? kids.reduce((a, c) => a + outer(c), 0) + Math.max(0, kids.length - 1) * al.gap
      : Math.max(0, ...kids.map(outer))
  return inner + (al.padding?.l ?? 0) + (al.padding?.r ?? 0)
}

/**
 * A group with no content in flow at `bp` (docs/spec/auto-layout.md, Sizing): every shown
 * child absolute (or pinned to `stay`), at least one shown. It keeps its design proportions
 * (`ratio`), or its stored height when it holds only lines (`rule`); otherwise it hugs.
 */
export function contentless(g: GroupElement, bp: Width): 'ratio' | 'rule' | undefined {
  if (!g.autoLayout || !(g.width > 0 && g.height > 0)) return undefined
  const shown = g.children
    .filter(
      (c) => !(bp === 'desktop' ? !!c.hidden : (overrideAt(c.responsive, bp).hidden ?? !!c.hidden)),
    )
    .map((c) => effectiveElement(c, bp))
  if (!shown.length || shown.some((c) => !c.layout?.absolute && c.layout?.pin !== 'stay'))
    return undefined
  return shown.every((c) => c.type === 'line') ? 'rule' : 'ratio'
}

/**
 * The height that keeps an element's stored proportions at width `w`. At its stored width
 * (to the hundredth of a pixel the stored geometry is rounded to) it is its stored height:
 * a proportion read back from rounded geometry would otherwise grow or shrink the box a
 * little on every relayout, and everything below it with it.
 */
function storedAspectHeight(el: CanvasElement, w: number): number {
  if (!el.width) return el.height
  return Math.abs(w - el.width) < 0.01 ? el.height : (w * el.height) / el.width
}

/** the height a group with no content in flow keeps at width `w` (0: it hugs as usual) */
function contentlessHeight(g: GroupElement, w: number, bp: Width): number {
  const kind = contentless(g, bp)
  return kind === 'rule' ? g.height : kind === 'ratio' ? storedAspectHeight(g, w) : 0
}

/** the height an element takes at a width, laying out its content when it hugs */
function heightAt(el: CanvasElement, w: number, ctx: Ctx): number {
  if (!ctx.heights) return heightOfAt(el, w, ctx)
  const key = `${el.id}@${w}`
  let h = ctx.heights.get(key)
  if (h === undefined) ctx.heights.set(key, (h = heightOfAt(el, w, ctx)))
  return h
}

function heightOfAt(el: CanvasElement, w: number, ctx: Ctx): number {
  const s = sizing(el)
  if (s.height === 'ratio') return s.ratio ? w / s.ratio : storedAspectHeight(el, w)
  if (el.type === 'group' && ctx.bp !== 'desktop' && overrideAt(el.responsive, ctx.bp).collapse)
    return Math.max(MENU_BUTTON, s.minHeight ?? 0)
  if (s.height === 'hug') {
    // the desktop range's spacing factor applies to a designed minimum height too
    const k =
      ctx.bp === 'desktop' && ctx.kind !== 'app'
        ? Math.max(0.7, Math.min(1, ctx.width / ctx.designWidth))
        : 1
    const min = (s.minHeight ?? 0) * k
    if (el.type === 'text') {
      const t = ctx.bp === 'desktop' ? el : { ...el, text: softText(el) }
      return Math.max(
        min,
        ctx.measure(
          t,
          w,
          ctx.bp === 'desktop' ? fontSizeAt(el, ctx.width, ctx.designWidth, ctx.kind) : el.fontSize,
        ),
      )
    }
    if (el.type === 'group' && el.autoLayout)
      return Math.max(
        min,
        contentlessHeight(el, w, ctx.bp),
        layoutGroup(el, 0, 0, w, undefined, ctx, false),
      )
  }
  return el.height
}

/** an element's height at a width at desktop (what the converter measures with) */
export function heightOf(el: CanvasElement, width: number, measure: MeasureText): number {
  // at desktop, at the design width: no breakpoint or fluid size applies
  const big = Number.MAX_SAFE_INTEGER
  return heightAt(el, width, {
    bp: 'desktop',
    width: big,
    designWidth: big,
    measure,
    rtl: false,
    boxes: new Map(),
  })
}

/** its own content holds a filling element open: a text, or a group with content in flow */
export const heldOpen = (el: CanvasElement, bp: Width): boolean =>
  el.type === 'text' || (el.type === 'group' && !!el.autoLayout && !contentless(el, bp))

/** a group whose height is not its content's alone: its filling children share what is left */
export const hasRoom = (g: GroupElement): boolean =>
  sizing(g).height !== 'hug' || (sizing(g).minHeight ?? 0) > 0

/**
 * The share of a column's free space that a child of it takes; `siblings`: the column's children.
 * In a column that only hugs, a picture starts at its stored height, the last relayout's: beside a
 * filling text or group it takes nothing, else it would take a share more on every relayout.
 */
export function fillGrow(
  c: CanvasElement,
  siblings: CanvasElement[],
  room: boolean,
  bp: Width,
): number {
  const fills = (e: CanvasElement) => sizing(e).height === 'fill'
  const { grow = 1, minHeight } = sizing(c)
  if (!fills(c)) return 0
  const open = (e: CanvasElement) =>
    fills(e) && !e.hidden && !e.layout?.absolute && e.layout?.pin !== 'stay' && heldOpen(e, bp)
  return room || minHeight || heldOpen(c, bp) || !siblings.some(open) ? grow : 0
}

/**
 * What a column's filling child takes before it grows: its content (its own filling children at
 * their least: they have room), else its minimum, else nothing; its stored height in a column
 * that only hugs, where it would vanish.
 */
function fillBasis(c: CanvasElement, w: number, room: boolean, k: number, ctx: Ctx): number {
  const { minHeight } = sizing(c)
  if (heldOpen(c, ctx.bp)) {
    const collapsed = ctx.bp !== 'desktop' && overrideAt(c.responsive, ctx.bp).collapse
    if (c.type === 'group' && !collapsed) return layoutGroup(c, 0, 0, w, undefined, ctx, false)
    const layout = { ...c.layout, height: 'hug', minHeight: 0 }
    // no width of its own: a measure takes the stored height for the text's at the stored width,
    // and a filling text's is the share it had
    return heightAt({ ...c, layout, width: 0 } as CanvasElement, w, ctx)
  }
  return minHeight ? minHeight * k : room ? 0 : c.height
}

/**
 * Lays out an auto-layout container's children inside (x, y, w, h); `h` absent: it hugs.
 * Returns its height. With `record` false it only measures. `whole`: a hugging height is
 * whole pixels, as a page stores it, so the absolute children it stretches are placed in
 * the box the page keeps (else each relayout would move them by the rounding). `room`: a
 * group's `hasRoom`.
 */
function layoutAuto(
  al: AutoLayout,
  children: CanvasElement[],
  x: number,
  y: number,
  w: number,
  h: number | undefined,
  design: { w: number; h: number },
  ctx: Ctx,
  record: boolean,
  room: boolean,
  whole = false,
): number {
  // desktop spacing shrinks with the viewport below the design width, to 70 % (docs/spec/auto-layout.md)
  const k = ctx.bp === 'desktop' ? Math.max(0.7, Math.min(1, ctx.width / ctx.designWidth)) : 1
  const ins = (i: Insets): Insets =>
    k === 1 ? i : { t: i.t * k, r: i.r * k, b: i.b * k, l: i.l * k }
  if (k !== 1)
    al = {
      ...al,
      gap: al.gap * k,
      ...(al.lineGap !== undefined ? { lineGap: al.lineGap * k } : {}),
      padding: ins(al.padding ?? NO),
    }
  // padding and margins are logical (start, end): on a right-to-left page `l` is the right side
  const pad = physicalSides(al.padding ?? NO, ctx.rtl)
  const cw = Math.max(0, w - pad.l - pad.r)
  const all = children.map((c) => effectiveElement(c, ctx.bp))
  // an accordion shows its headings, closed
  const shown = all.filter((c, i) => {
    if (isHidden(children[i]!, ctx) || closedIds.has(children[i]!.id)) {
      if (record) hide(children[i]!, ctx)
      return false
    }
    return true
  })
  // in `order`, else the array index (docs/spec/auto-layout.md, Container algorithm)
  const index = new Map(children.map((c, i) => [c.id, i]))
  const flow = shown
    .map((c) => ({ c, i: index.get(c.id) ?? 0 }))
    .map((x) => ({ ...x, order: overrideAt(x.c.responsive, ctx.bp).order ?? x.i }))
    .filter((x) => !sizing(x.c).absolute && x.c.layout?.pin !== 'stay')
    .sort((a, b) => a.order - b.order || a.i - b.i)
    .map((x) => x.c)
  const m = (c: CanvasElement) => physicalSides(ins(c.layout?.margin ?? NO), ctx.rtl)
  let height: number
  if (al.direction === 'column') {
    // cross sizes first, then heights, stacked
    const items = flow.map((c) => {
      const s = sizing(c)
      const mm = m(c)
      const avail = Math.max(0, cw - mm.l - mm.r)
      const wide =
        s.width === 'fill' || (al.align === 'stretch' && s.width !== 'fixed')
          ? avail
          : Math.min(clampW(naturalWidth(c, ctx), s), avail)
      const width = clampW(wide, s)
      const grow = fillGrow(c, flow, room, ctx.bp)
      const base = grow ? fillBasis(c, width, room, k, ctx) : heightAt(c, width, ctx)
      const min = grow ? (s.minHeight ?? 0) * k : 0
      return { c, w: width, h: Math.max(base, min), base, min, mm, grow }
    })
    const content =
      items.reduce((a, it) => a + it.h + it.mm.t + it.mm.b, 0) +
      Math.max(0, items.length - 1) * al.gap
    height = h ?? content + pad.t + pad.b
    let free = Math.max(0, height - pad.t - pad.b - content)
    const fills = items.filter((it) => it.grow)
    if (fills.length && free) {
      const share = fills.reduce((a, it) => a + it.h, free)
      const got = shareFill(
        fills.map((it) => ({ grow: it.grow, minWidth: it.min })),
        share,
        fills.map((it) => it.base),
      )
      for (const [i, it] of fills.entries()) it.h = got[i]!
      free = Math.max(0, share - got.reduce((a, h) => a + h, 0))
    }
    let cy = y + pad.t
    let between = al.gap
    // a bottom bar takes the free space above it (CSS margin-top: auto)
    const pinned = items.findIndex((it) => it.c.layout?.pin === 'bottom')
    if (pinned >= 0) {
      for (const [i, it] of items.entries()) {
        if (i === pinned) cy += free
        const left = x + pad.l + it.mm.l
        const room = cw - it.mm.l - it.mm.r
        const off = al.align === 'center' ? (room - it.w) / 2 : al.align === 'end' ? room - it.w : 0
        const cx = ctx.rtl && al.align !== 'center' ? left + room - it.w - off : left + off
        if (record) place(it.c, cx, cy + it.mm.t, it.w, it.h, ctx)
        cy += it.mm.t + it.h + it.mm.b + al.gap
      }
    } else if (al.justify === 'center') cy += free / 2
    else if (al.justify === 'end') cy += free
    else if (al.justify === 'space-between' && items.length > 1)
      between += free / (items.length - 1)
    if (pinned < 0)
      for (const it of items) {
        const left = x + pad.l + it.mm.l
        const room = cw - it.mm.l - it.mm.r
        const off = al.align === 'center' ? (room - it.w) / 2 : al.align === 'end' ? room - it.w : 0
        // a column's start is the left edge in either direction; rtl mirrors start and end
        const cx = ctx.rtl && al.align !== 'center' ? left + room - it.w - off : left + off
        if (record) place(it.c, cx, cy + it.mm.t, it.w, it.h, ctx)
        cy += it.mm.t + it.h + it.mm.b + between
      }
  } else {
    // rows: main sizes, lines, then fill shares and cross sizes
    // a swipe row: each child min(80 %, 320 px) wide, the row running past the edge
    const swipe = al.swipe ? Math.min(0.8 * cw, 320) : 0
    const base = flow.map((c) => {
      const s = swipe ? { ...sizing(c), width: 'fixed' as const } : sizing(c)
      const mm = m(c)
      const main = swipe
        ? Math.max(swipe, s.minWidth ?? 0)
        : s.width === 'fill'
          ? 0
          : Math.min(clampW(naturalWidth(c, ctx), s), cw)
      return { c, s, mm, main, basis: s.width === 'fill' ? (s.minWidth ?? 0) : main }
    })
    const lines: (typeof base)[] = []
    let line: typeof base = []
    let used = 0
    for (const it of base) {
      const need = it.basis + it.mm.l + it.mm.r + (line.length ? al.gap : 0)
      if (al.wrap && !al.swipe && line.length && used + need > cw + 0.01) {
        lines.push(line)
        line = []
        used = 0
      }
      used += line.length ? need : it.basis + it.mm.l + it.mm.r
      line.push(it)
    }
    if (line.length) lines.push(line)
    const lineGap = al.lineGap ?? al.gap
    const laid = lines.map((ln) => {
      const fixed =
        ln.reduce((a, it) => a + it.main + it.mm.l + it.mm.r, 0) + (ln.length - 1) * al.gap
      const fills = ln.filter((it) => it.s.width === 'fill')
      const shares = shareFill(
        fills.map((it) => it.s),
        Math.max(0, cw - fixed),
      )
      const sized = ln.map((it) => {
        const wv = it.s.width === 'fill' ? shares[fills.indexOf(it)] : it.main
        const stretch = al.align === 'stretch' && it.s.height !== 'fixed' && it.s.height !== 'ratio'
        return { ...it, w: wv, h: stretch && it.s.height === 'fill' ? 0 : heightAt(it.c, wv, ctx) }
      })
      // one line in a row of definite height: the line is the content box's height (CSS)
      const own = lines.length === 1 && h !== undefined ? Math.max(0, h - pad.t - pad.b) : 0
      const tall = Math.max(own, ...sized.map((it) => it.h + it.mm.t + it.mm.b))
      for (const it of sized)
        if (
          it.s.height === 'fill' ||
          (al.align === 'stretch' &&
            it.s.height !== 'fixed' &&
            it.s.height !== 'ratio' &&
            it.c.type !== 'text')
        )
          it.h = tall - it.mm.t - it.mm.b
      const usedW =
        sized.reduce((a, it) => a + it.w + it.mm.l + it.mm.r, 0) + (sized.length - 1) * al.gap
      return { sized, tall, left: Math.max(0, cw - usedW) }
    })
    const content = laid.reduce((a, l) => a + l.tall, 0) + Math.max(0, laid.length - 1) * lineGap
    height = h ?? content + pad.t + pad.b
    let cy = y + pad.t
    for (const ln of laid) {
      let cx = 0
      let between = al.gap
      if (al.justify === 'center') cx += ln.left / 2
      else if (al.justify === 'end') cx += ln.left
      else if (al.justify === 'space-between' && ln.sized.length > 1)
        between += ln.left / (ln.sized.length - 1)
      for (const it of ln.sized) {
        const room = ln.tall - it.mm.t - it.mm.b
        const off = al.align === 'center' ? (room - it.h) / 2 : al.align === 'end' ? room - it.h : 0
        // `mm` is physical here: in rtl the right margin is the leading one
        const lead = ctx.rtl ? it.mm.r : it.mm.l
        const from = cx + lead
        const px = ctx.rtl ? x + pad.l + cw - from - it.w : x + pad.l + from
        if (record) place(it.c, px, cy + it.mm.t + off, it.w, it.h, ctx)
        cx += it.mm.l + it.w + it.mm.r + between
      }
      cy += ln.tall + lineGap
    }
  }
  if (whole && h === undefined) height = Math.round(height)
  if (record)
    for (const c of shown.filter((c) => sizing(c).absolute || c.layout?.pin === 'stay'))
      if (c.layout?.pin === 'stay')
        // a floating child: where it was designed on the screen (the viewport at the top)
        placeByConstraints(
          c,
          { x: 0, y: 0, w: ctx.width, h: ctx.viewportHeight ?? design.h },
          design,
          ctx,
        )
      else placeByConstraints(c, { x, y, w, h: height }, design, ctx)
  return height
}

/**
 * Absent constraints: left and top, except that a child covering its parent's whole width
 * (height) as designed stretches with it (a bar's background).
 */
export function defaultConstraints(
  c: CanvasElement,
  design: { w: number; h: number },
): NonNullable<LayoutChild['constraints']> {
  const wide = design.w > 0 && c.x <= 1 && c.x + c.width >= design.w - 1
  const tall = design.h > 0 && c.y <= 1 && c.y + c.height >= design.h - 1
  return { h: wide ? 'left-right' : 'left', v: tall ? 'top-bottom' : 'top' }
}

/** a child placed by its constraints in its parent's box, from its stored offsets */
function placeByConstraints(
  c: CanvasElement,
  parent: { x: number; y: number; w: number; h: number },
  design: { w: number; h: number },
  ctx: Ctx,
  k?: number,
) {
  if (k !== undefined) {
    place(c, parent.x + c.x * k, parent.y + c.y * k, c.width * k, c.height * k, ctx, k)
    return
  }
  const con = c.layout?.constraints ?? defaultConstraints(c, design)
  const axis = (mode: string, off: number, size: number, p0: number, pd: number, dd: number) => {
    switch (mode) {
      case 'right':
      case 'bottom':
        // the far edge keeps its distance: left = parent's far edge − (far distance + size)
        return [p0 + pd - (dd - off), size]
      case 'left-right':
      case 'top-bottom':
        return [p0 + off, Math.max(0, pd - (dd - size))]
      case 'center':
        return [p0 + pd / 2 + (off + size / 2 - dd / 2) - size / 2, size]
      case 'scale':
        return dd ? [p0 + (off / dd) * pd, (size / dd) * pd] : [p0 + off, size]
      default:
        return [p0 + off, size]
    }
  }
  const [x, w] = axis(con.h, c.x, c.width, parent.x, parent.w, design.w)
  const [y, h] = axis(con.v, c.y, c.height, parent.y, parent.h, design.h)
  place(c, x!, y!, w!, h!, ctx)
}

/** records an element's box and lays out its content */
function place(el: CanvasElement, x: number, y: number, w: number, h: number, ctx: Ctx, scale = 1) {
  ctx.boxes.set(el.id, { x, y, width: w, height: h, hidden: false, scale })
  if (el.type !== 'group') return
  if (ctx.bp !== 'desktop' && overrideAt(el.responsive, ctx.bp).collapse) {
    ctx.boxes.set(el.id, { x, y, width: w, height: h, hidden: false, scale, menu: true })
    for (const c of el.children) hide(c, ctx)
    return
  }
  if (scale !== 1) {
    // scaled art draws its content as designed: its children's breakpoint overrides never show
    for (const c of el.children) {
      if (c.hidden) hide(c, ctx)
      else placeByConstraints(c, { x, y, w, h }, { w: el.width, h: el.height }, ctx, scale)
    }
    return
  }
  layoutGroup(el, x, y, w, h, ctx, true)
}

function layoutGroup(
  g: GroupElement,
  x: number,
  y: number,
  w: number,
  h: number | undefined,
  ctx: Ctx,
  record: boolean,
): number {
  const own = effectiveElement(g, ctx.bp)
  const stored = ctx.design?.get(g.id) ?? { w: g.width, h: g.height }
  if (own.autoLayout) {
    const hugs = sizing(own).height === 'hug'
    const was = closedIds
    if (ctx.bp !== 'desktop' && overrideAt(g.responsive, ctx.bp).accordion)
      closedIds = new Set([
        ...was,
        ...accordionPairs(g.children).flatMap((p) => p.body.map((b) => b.id)),
      ])
    try {
      return layoutAuto(
        own.autoLayout,
        g.children,
        x,
        y,
        w,
        hugs && !record ? undefined : h,
        stored,
        ctx,
        record,
        hasRoom(own),
      )
    } finally {
      closedIds = was
    }
  }
  if (!record) return g.height
  if (g.scaleContent) {
    const k = stored.w ? w / stored.w : 1
    for (const c of g.children) {
      if (c.hidden) hide(c, ctx)
      else placeByConstraints(c, { x, y, w, h: h ?? g.height }, stored, ctx, k)
    }
    return h ?? g.height
  }
  for (const c of g.children) {
    const e = effectiveElement(c, ctx.bp)
    if (isHidden(c, ctx)) hide(c, ctx)
    else placeByConstraints(e, { x, y, w, h: h ?? g.height }, stored, ctx)
  }
  return h ?? g.height
}

/** every group's stored size, by id */
function groupSizes(page: Page): Map<string, { w: number; h: number }> {
  const out = new Map<string, { w: number; h: number }>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els)
      if (el.type === 'group') {
        out.set(el.id, { w: el.width, h: el.height })
        walk(el.children)
      }
  }
  walk(page.elements)
  return out
}

/**
 * Every element's box at a viewport `width` (docs/spec/auto-layout.md, Layout engine), and
 * the page's height. A page without auto layout keeps its stored boxes.
 */
export function resolveLayout(
  page: Page,
  width: number,
  measure: MeasureText,
  opts: ResolveOptions = {},
): { boxes: Map<string, Resolved>; height: number } {
  const app = opts.kind === 'app'
  // an app on a desktop window is a phone-wide column in the middle
  const wide = app && width >= APP.desktopFrom
  const w = wide ? APP.maxWidth : width
  const x0 = wide ? (width - w) / 2 : 0
  const ctx: Ctx = {
    bp: breakpointAt(width, opts.kind),
    width: w,
    kind: opts.kind,
    viewportHeight: opts.viewportHeight,
    // apps have no fluid range: the design width is the width
    designWidth: app ? w : (opts.designWidth ?? width),
    measure,
    rtl: !!opts.rtl,
    boxes: new Map(),
    design: groupSizes(page),
    heights: new Map(),
  }
  const design = { w: opts.designWidth ?? width, h: page.height ?? opts.designHeight ?? 0 }
  const p = effectivePage(page, ctx.bp)
  if (p.autoLayout) {
    // a hugging page: lay out to find its height (an app screen: at least the viewport's),
    // then place its children
    let h: number | undefined
    // never the page's own height, which is the last layout's
    const screen = opts.viewportHeight ?? opts.designHeight
    if (app && screen) {
      const content = layoutAuto(
        p.autoLayout,
        page.elements,
        x0,
        0,
        w,
        undefined,
        design,
        { ...ctx, boxes: new Map() },
        false,
        true,
      )
      h = Math.max(content, screen)
    }
    const height = layoutAuto(
      p.autoLayout,
      page.elements,
      x0,
      0,
      w,
      h,
      design,
      ctx,
      true,
      app,
      true,
    )
    return { boxes: ctx.boxes, height }
  }
  const height = page.height ?? opts.designHeight ?? 0
  for (const el of page.elements) {
    if (isHidden(el, ctx)) hide(el, ctx)
    else
      placeByConstraints(
        effectiveElement(el, ctx.bp),
        { x: 0, y: 0, w: width, h: height },
        design,
        ctx,
      )
  }
  return { boxes: ctx.boxes, height }
}

/**
 * The page with its stored geometry set to the layout at `width` (the document's width):
 * what the editor writes back after a change inside auto layout. Children keep coordinates
 * relative to their group, as stored.
 */
export function relayoutPage(
  page: Page,
  width: number,
  measure: MeasureText,
  opts: ResolveOptions = {},
): Page {
  const { boxes, height } = resolveLayout(page, width, measure, { designWidth: width, ...opts })
  const r1 = (n: number) => Math.round(n * 100) / 100
  const visit = (els: CanvasElement[], ox: number, oy: number): CanvasElement[] =>
    els.map((el) => {
      const b = boxes.get(el.id)
      if (!b || b.hidden) return el
      const out = {
        ...el,
        x: r1(b.x - ox),
        y: r1(b.y - oy),
        width: r1(b.width),
        height: r1(b.height),
      }
      if (out.type === 'group') out.children = visit(out.children, b.x, b.y)
      return out as CanvasElement
    })
  return {
    ...page,
    elements: visit(page.elements, 0, 0),
    ...(page.autoLayout ? { height: Math.round(height) } : {}),
  }
}
