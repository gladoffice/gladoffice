// SPDX-License-Identifier: Apache-2.0
// The converter's context and element helpers (docs/spec/auto-layout.md, Converter): the
// placed elements of the page, new wrapper groups, paint order, breakpoint overrides and
// insets, shared by the builders in layout/convert.ts.
import type { AutoLayout, CanvasElement, GroupElement, Insets, LayoutChild, Page } from '../types'
import type { RBox, RSection } from './cut'
import { isRunning, minFontSize, setOverride } from './breakpoints'
import type { MeasureText } from './resolve'
import { physicalSides } from './direction'

export const NO: Insets = { t: 0, r: 0, b: 0, l: 0 }
export const r1 = (n: number) => Math.round(n * 10) / 10

export const auto = (more: Partial<AutoLayout>): AutoLayout => ({
  direction: 'column',
  gap: 0,
  padding: { ...NO },
  align: 'start',
  justify: 'start',
  ...more,
})

export interface Placed {
  el: CanvasElement
  /** page px of its top-left, unrotated */
  x: number
  y: number
}

export interface Ctx {
  W: number
  els: Map<string, Placed>
  measure: MeasureText
  rtl: boolean
  n: number
  prefix: string
  /** ids already in use (the page's, or the group's): a new wrapper never takes one */
  taken: Set<string>
  /** the ids of new wrapper groups */
  wrappers: string[]
  /** building a topbar: its columns keep their widths */
  bar?: boolean
  /** an app screen (docs/spec/auto-layout.md, Apps): no website breakpoints */
  app?: boolean
  /** the page's sections, in order */
  sections?: RSection[]
  /** the page's height as designed */
  H: number
  /** building a FAQ section */
  faq?: boolean
  /** outside any column: a stack may reach its texts' real boxes */
  widen?: boolean
}

/** a website breakpoint override; an app screen takes none of them (it has its own) */
export function over<T extends CanvasElement>(
  ctx: Ctx,
  el: T,
  bp: 'tablet' | 'phone',
  patch: Parameters<typeof setOverride>[2],
): T {
  return ctx.app ? el : setOverride(el, bp, patch)
}

/** every id in `els`, their descendants' too, added to `to` */
export function idsOf(els: CanvasElement[], to: Set<string>): Set<string> {
  for (const e of els) {
    to.add(e.id)
    if (e.type === 'group') idsOf(e.children, to)
  }
  return to
}

export function placedById(page: Page): Map<string, Placed> {
  const out = new Map<string, Placed>()
  const walk = (els: CanvasElement[], dx: number, dy: number) => {
    for (const el of els) {
      out.set(el.id, { el, x: el.x + dx, y: el.y + dy })
      if (el.type === 'group') walk(el.children, el.x + dx, el.y + dy)
    }
  }
  walk(page.elements, 0, 0)
  return out
}

/**
 * The converter measures insets as drawn (left, right); stored ones are logical, an rtl
 * page's start on its right (`physicalSides`): every padding and margin it set, turned
 * round. What an element already had (a kept auto-layout group) stays as stored.
 */
export function logical(els: CanvasElement[], before: Map<string, Placed>): CanvasElement[] {
  return els.map((e) => {
    const o = before.get(e.id)?.el
    const out = { ...e } as CanvasElement
    if (out.layout?.margin && out.layout.margin !== o?.layout?.margin)
      out.layout = { ...out.layout, margin: physicalSides(out.layout.margin, true) }
    if (
      out.type === 'group' &&
      out.autoLayout &&
      out.autoLayout !== (o as GroupElement | undefined)?.autoLayout
    )
      out.autoLayout = { ...out.autoLayout, padding: physicalSides(out.autoLayout.padding, true) }
    if (e.responsive)
      out.responsive = Object.fromEntries(
        Object.entries(e.responsive).map(([bp, v]) => {
          const was = o?.responsive?.[bp as keyof typeof e.responsive]
          if (!v || v === was) return [bp, v]
          const w = { ...v }
          if (v.layout?.margin && v.layout.margin !== was?.layout?.margin)
            w.layout = { ...v.layout, margin: physicalSides(v.layout.margin, true) }
          if (v.autoLayout?.padding && v.autoLayout.padding !== was?.autoLayout?.padding)
            w.autoLayout = { ...v.autoLayout, padding: physicalSides(v.autoLayout.padding, true) }
          return [bp, w]
        }),
      )
    if (out.type === 'group') out.children = logical(out.children, before)
    return out
  })
}

export function wrapper(
  ctx: Ctx,
  box: RBox,
  children: CanvasElement[],
  more: Partial<GroupElement> = {},
): GroupElement {
  let id = `${ctx.prefix}-al-${++ctx.n}`
  while (ctx.taken.has(id)) id = `${ctx.prefix}-al-${++ctx.n}`
  ctx.taken.add(id)
  ctx.wrappers.push(id)
  return {
    id,
    type: 'group',
    x: box.x,
    y: box.y,
    width: box.w,
    height: box.h,
    rotation: 0,
    opacity: 1,
    children,
    ...more,
  }
}

export const withLayout = (el: CanvasElement, l: LayoutChild): CanvasElement => ({
  ...el,
  layout: { ...el.layout, ...l },
})

/** a copy of an element at page coordinates, its children too (the draft is built so) */
export function at(ctx: Ctx, id: string): CanvasElement | null {
  const p = ctx.els.get(id)
  if (!p) return null
  const deep = (el: CanvasElement, x: number, y: number): CanvasElement =>
    el.type === 'group'
      ? ({
          ...el,
          x,
          y,
          children: el.children.map((c) => deep(c, x + c.x, y + c.y)),
        } as CanvasElement)
      : ({ ...el, x, y } as CanvasElement)
  return deep(p.el, p.x, p.y)
}

/** the box an element really occupies (its real box, not the cut's ink estimate) */
export function realBox(ctx: Ctx, id: string, fallback: RBox): RBox {
  const p = ctx.els.get(id)
  return p ? { x: p.x, y: p.y, w: p.el.width, h: p.el.height } : fallback
}

/** paint order: an element's place in the design's drawing order (`ctx.els` is in it) */
const zIndex = new WeakMap<Map<string, Placed>, Map<string, number>>()
export function z(ctx: Ctx, id: string): number {
  let m = zIndex.get(ctx.els)
  if (!m) zIndex.set(ctx.els, (m = new Map([...ctx.els.keys()].map((k, i) => [k, i]))))
  return m.get(id) ?? -1
}

/** elements in the design's paint order (Converter, Paint order) */
export const painted = (ctx: Ctx, els: CanvasElement[]) =>
  [...els].sort((a, b) => z(ctx, a.id) - z(ctx, b.id))

/**
 * Decoration taken out of a group's flow goes behind its content, unless the design drew it
 * over everything of that content it overlaps (a stamp on a card): a card or band drawn
 * behind a text is never put over it (Converter, Paint order).
 */
export function drawnOver(ctx: Ctx, id: string, box: RBox, group: string): boolean {
  const g = ctx.els.get(group)?.el
  if (g?.type !== 'group') return false
  const under: string[] = []
  const visit = (els: CanvasElement[]) => {
    for (const e of els) {
      if (e.id === id) continue
      if (e.type === 'group') {
        visit(e.children)
        continue
      }
      const p = ctx.els.get(e.id)
      if (!p) continue
      const w = Math.min(p.x + e.width, box.x + box.w) - Math.max(p.x, box.x)
      const h = Math.min(p.y + e.height, box.y + box.h) - Math.max(p.y, box.y)
      if (w > 0 && h > 0) under.push(e.id)
    }
  }
  visit(g.children)
  return under.length > 0 && under.every((u) => z(ctx, u) < z(ctx, id))
}

/** text: the phone (and tablet) sizes of display type */
export function typeOverrides(ctx: Ctx, el: CanvasElement): CanvasElement {
  if (el.type !== 'text' || el.fontSize <= 22) return el
  let out: CanvasElement = el
  // under 0.7 of the design, so the desktop range (from 0.71 of 1440) is plain proportion
  const tablet = Math.round(Math.max(minFontSize(el.fontSize), el.fontSize * 0.68))
  if (el.fontSize >= 40 && tablet < el.fontSize)
    out = over(ctx, out, 'tablet', { fontSize: tablet })
  // a phone's type rhythm: punchy display sizes (Mobile patterns)
  const phone = Math.round(Math.min(el.fontSize, 14 + 0.4 * el.fontSize))
  if (phone < el.fontSize) out = over(ctx, out, 'phone', { fontSize: phone })
  return out
}

/** running text breathes on a phone: a line height of at least 1.5 (Mobile patterns) */
export function leading(ctx: Ctx, el: CanvasElement): CanvasElement {
  if (el.type !== 'text' || !isRunning(el) || (el.lineHeight || 1.2) >= 1.5) return el
  return over(ctx, el, 'phone', { lineHeight: 1.5 })
}

/** the padding around content: its top from the cut, its sides from the built element */
export function inset(outer: RBox, cut: RBox, inner: CanvasElement | null): Insets {
  const x = inner ? inner.x : cut.x
  const w = inner ? inner.width : cut.w
  return {
    t: r1(Math.max(0, cut.y - outer.y)),
    l: r1(Math.max(0, x - outer.x)),
    // the design's own inset (tablet and phone overrides narrow it)
    r: r1(Math.max(0, outer.x + outer.w - x - w)),
    b: 0,
  }
}

/**
 * A container's content placed as designed: it fills the padding box, unless it reaches past
 * the container (a turned picture on a turned card), where it keeps its width and the
 * overhang becomes a negative margin.
 */
export function placeInner(outer: RBox, cut: RBox, inner: CanvasElement): CanvasElement {
  const l = inner.x - outer.x
  const r = outer.x + outer.w - inner.x - inner.width
  const t = cut.y - outer.y
  if (l >= 0 && r >= 0 && t >= 0) return withLayout(inner, { width: 'fill' })
  // it keeps its designed width even where the container is narrower (a label wider than
  // its pill), so its words never break apart
  return withLayout(inner, {
    width: 'fixed',
    minWidth: r1(inner.width),
    margin: { t: r1(Math.min(0, t)), r: 0, b: 0, l: r1(Math.min(0, l)) },
  })
}
