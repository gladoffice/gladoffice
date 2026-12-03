// SPDX-License-Identifier: Apache-2.0
// The converter (docs/spec/auto-layout.md, Converter): an absolute website page turned into
// auto layout, from the cut of layout/cut.ts. Element ids, roles, links and animations are
// kept; new wrapper groups get ids `<page>-al-<n>`. After converting, the page relayouts
// at the design width to its design boxes, which `convertPage` checks.
import type {
  AutoLayout,
  CanvasElement,
  GroupElement,
  Insets,
  LayoutChild,
  LayoutOverride,
  Page,
} from '../types'
import { cutChildren, responsiveLayout, tilted, type RBox, type RNode, type RSection } from './cut'
import {
  APP,
  BREAKPOINTS,
  isRunning,
  minFontSize,
  setOverride,
  type LayoutKind,
} from './breakpoints'
import { accordionPairs, heightOf, relayoutPage, resolveLayout, type MeasureText } from './resolve'
import { physicalSides } from './direction'

const NO: Insets = { t: 0, r: 0, b: 0, l: 0 }
const r1 = (n: number) => Math.round(n * 10) / 10

const auto = (more: Partial<AutoLayout>): AutoLayout => ({
  direction: 'column',
  gap: 0,
  padding: { ...NO },
  align: 'start',
  justify: 'start',
  ...more,
})

interface Placed {
  el: CanvasElement
  /** page px of its top-left, unrotated */
  x: number
  y: number
}

interface Ctx {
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
function over<T extends CanvasElement>(
  ctx: Ctx,
  el: T,
  bp: 'tablet' | 'phone',
  patch: Parameters<typeof setOverride>[2],
): T {
  return ctx.app ? el : setOverride(el, bp, patch)
}

/** every id in `els`, their descendants' too, added to `to` */
function idsOf(els: CanvasElement[], to: Set<string>): Set<string> {
  for (const e of els) {
    to.add(e.id)
    if (e.type === 'group') idsOf(e.children, to)
  }
  return to
}

function placedById(page: Page): Map<string, Placed> {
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
function logical(els: CanvasElement[], before: Map<string, Placed>): CanvasElement[] {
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

function wrapper(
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

const withLayout = (el: CanvasElement, l: LayoutChild): CanvasElement => ({
  ...el,
  layout: { ...el.layout, ...l },
})

/** a copy of an element at page coordinates, its children too (the draft is built so) */
function at(ctx: Ctx, id: string): CanvasElement | null {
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
function realBox(ctx: Ctx, id: string, fallback: RBox): RBox {
  const p = ctx.els.get(id)
  return p ? { x: p.x, y: p.y, w: p.el.width, h: p.el.height } : fallback
}

/** paint order: an element's place in the design's drawing order (`ctx.els` is in it) */
const zIndex = new WeakMap<Map<string, Placed>, Map<string, number>>()
function z(ctx: Ctx, id: string): number {
  let m = zIndex.get(ctx.els)
  if (!m) zIndex.set(ctx.els, (m = new Map([...ctx.els.keys()].map((k, i) => [k, i]))))
  return m.get(id) ?? -1
}

/** elements in the design's paint order (Converter, Paint order) */
const painted = (ctx: Ctx, els: CanvasElement[]) =>
  [...els].sort((a, b) => z(ctx, a.id) - z(ctx, b.id))

/**
 * Decoration taken out of a group's flow goes behind its content, unless the design drew it
 * over everything of that content it overlaps (a stamp on a card): a card or band drawn
 * behind a text is never put over it (Converter, Paint order).
 */
function drawnOver(ctx: Ctx, id: string, box: RBox, group: string): boolean {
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
function typeOverrides(ctx: Ctx, el: CanvasElement): CanvasElement {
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
function leading(ctx: Ctx, el: CanvasElement): CanvasElement {
  if (el.type !== 'text' || !isRunning(el) || (el.lineHeight || 1.2) >= 1.5) return el
  return over(ctx, el, 'phone', { lineHeight: 1.5 })
}

/** the padding around content: its top from the cut, its sides from the built element */
function inset(outer: RBox, cut: RBox, inner: CanvasElement | null): Insets {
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
function placeInner(outer: RBox, cut: RBox, inner: CanvasElement): CanvasElement {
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

/** a node as one element: a leaf itself, anything else a group */
function build(ctx: Ctx, node: RNode): CanvasElement | null {
  switch (node.kind) {
    case 'leaf': {
      const el = at(ctx, node.id)
      if (!el) return null
      let leafArt: CanvasElement | undefined
      // a turned element keeps its turn inside a box of its turned bounds, scaled as one
      if (tilted(el) && !node.floaters.length)
        return wrapper(ctx, node.box, [el], {
          scaleContent: true,
          layout: { width: 'fixed', height: 'ratio' },
        })
      const leaf = leading(
        ctx,
        typeOverrides(
          ctx,
          withLayout(
            el,
            el.type === 'text'
              ? { width: 'fixed', height: 'hug' }
              : el.height <= 8 || el.width <= 8
                ? { width: el.width <= 8 ? 'fixed' : 'fill', height: 'fixed' }
                : { width: 'fixed', height: 'ratio' },
          ),
        ),
      )
      // art direction: a phone crops very tall or very wide pictures (Mobile patterns)
      if (el.type === 'image' && el.height > 8 && el.width > 8) {
        const r = el.width / el.height
        const to = r < 0.8 ? 0.8 : r > 1.78 ? 1.78 : 0
        if (to) leafArt = over(ctx, leaf, 'phone', { layout: { ratio: to } })
      }
      if (!node.floaters.length) return leafArt ?? leaf
      // a host and what rides on it: an auto-layout text host, a picture host scales as one
      // a turned host: its turned bounds, as the cut placed it
      const host = tilted(el) ? node.box : realBox(ctx, node.id, node.box)
      const riders = node.floaters
        .map((f) => at(ctx, f.id))
        .filter((e): e is CanvasElement => !!e)
        .map((e) => withLayout(e, { absolute: true, constraints: { h: 'scale', v: 'scale' } }))
      if (el.type === 'text')
        return wrapper(
          ctx,
          host,
          painted(ctx, [
            withLayout(leaf, { width: 'fill' }),
            ...riders.map((r) => over(ctx, r, 'phone', { hidden: true })),
          ]),
          {
            autoLayout: auto({}),
            layout: { width: 'fixed', height: 'hug' },
          },
        )
      // in the design's paint order: a plane drawn behind the picture stays behind it
      const all = painted(ctx, [
        withLayout(leaf, { constraints: { h: 'scale', v: 'scale' } }),
        ...riders.map((r) => withLayout(r, { absolute: false })),
      ])
      return wrapper(ctx, host, all, {
        scaleContent: true,
        layout: { width: 'fixed', height: 'ratio' },
      })
    }
    case 'canvas': {
      // in the design's paint order, not the cut's (a bar's card stays behind its tabs)
      const kids = painted(
        ctx,
        node.ids.map((id) => at(ctx, id)).filter((e): e is CanvasElement => !!e),
      )
      // an app's art grows on a tablet only a little: its text would grow with it
      const cap = ctx.app ? { maxWidth: Math.round(node.box.w * 1.25) } : {}
      return wrapper(ctx, node.box, kids, {
        scaleContent: true,
        layout: { width: 'fixed', height: 'ratio', ...cap },
      })
    }
    case 'rows':
      return rows(ctx, node)
    case 'cols':
      return cols(ctx, node)
    case 'box': {
      const bg = at(ctx, node.id)
      if (!bg) return null
      const inner = build(ctx, node.inner)
      // a turned card is its own box, turned: the box is its unturned size, not its bounds;
      // a layer behind part of the content: the box is the union, the layer placed in it
      const own = node.behind ? node.box : tilted(bg) ? realBox(ctx, node.id, node.box) : node.box
      const pad = inset(own, node.inner.box, inner)
      const kids = [
        withLayout(bg, {
          absolute: true,
          constraints: node.behind
            ? { h: 'scale', v: 'scale' }
            : { h: 'left-right', v: 'top-bottom' },
        }),
      ]
      // a picture behind part of the content joins the flow on a phone, first (Mobile patterns)
      if (node.behind && bg.type === 'image')
        kids[0] = over(ctx, kids[0]!, 'phone', {
          order: -1,
          layout: { absolute: false, width: 'fill', height: 'ratio', margin: { ...NO, b: 16 } },
        })
      if (inner) kids.push(placeInner(own, node.inner.box, inner))
      let g: CanvasElement = wrapper(ctx, own, kids, {
        autoLayout: auto({ padding: pad }),
        layout: { width: 'fixed', height: 'hug', minHeight: r1(own.h) },
      })
      // below desktop a picture box keeps its proportions as it narrows; a shape box its content
      const tall = (avail: number) =>
        bg.type === 'image' ? Math.round(own.h * Math.min(1, avail / own.w)) : 0
      const side = (n: number) => ({
        t: Math.min(pad.t, 2 * n),
        r: Math.min(pad.r, n),
        b: Math.min(pad.t, n),
        l: Math.min(pad.l, n),
      })
      g = over(ctx, g, 'tablet', {
        layout: { minHeight: tall(BREAKPOINTS.tablet.preview - 80) },
        autoLayout: { padding: side(40) },
      })
      g = over(ctx, g, 'phone', {
        layout: { minHeight: tall(BREAKPOINTS.phone.preview - 40) },
        autoLayout: { padding: side(20) },
      })
      return g
    }
    case 'group': {
      const p = ctx.els.get(node.id)
      if (!p || p.el.type !== 'group') return null
      const inner = build(ctx, node.inner)
      // the group keeps its id, role, link and motion; its content is laid out inside it
      // decoration behind the content, unless the design drew it over all it overlaps
      const behind: CanvasElement[] = []
      const above: CanvasElement[] = []
      for (const f of node.floaters) {
        const e = at(ctx, f.id)
        if (!e) continue
        const k = withLayout(e, { absolute: true, constraints: { h: 'scale', v: 'scale' } })
        if (drawnOver(ctx, f.id, f.box, node.id)) above.push(k)
        else behind.push(k)
      }
      const kids: CanvasElement[] = [
        ...behind,
        ...(inner ? [placeInner(node.box, node.inner.box, inner)] : []),
        ...above,
      ]
      return {
        ...p.el,
        x: node.box.x,
        y: node.box.y,
        width: node.box.w,
        height: node.box.h,
        children: kids,
        autoLayout: auto({ padding: inset(node.box, node.inner.box, inner) }),
        // a card keeps its designed size on the desktop (a hover lift is sized for it)
        layout: { width: 'fixed', height: 'hug', minHeight: r1(node.box.h) },
        // a website's phone lets it shrink to its content (an app has no phone breakpoint)
        ...(ctx.app
          ? {}
          : {
              responsive: {
                ...p.el.responsive,
                phone: {
                  ...p.el.responsive?.phone,
                  layout: { ...p.el.responsive?.phone?.layout, minHeight: 0 },
                },
              },
            }),
      } as GroupElement
    }
  }
}

/** a vertical stack: each child's design inset and distance from the one above as margins */
function rows(ctx: Ctx, node: Extract<RNode, { kind: 'rows' }>): GroupElement {
  const kids: CanvasElement[] = []
  const built = node.children
    .map((c) => ({ c, el: build(ctx, c) }))
    .filter((x): x is { c: RNode; el: CanvasElement } => !!x.el)
  // as wide as the groups it holds (their columns reach their texts' real boxes); a text
  // box wider than its ink is cut to the stack instead, so it never reaches a neighbour
  // (a section's own stack, outside any column, reaches its texts' real boxes too)
  const groups = built
    .filter(({ el }) => el.type === 'group' || (ctx.widen && el.type === 'text'))
    .map(({ el }) => el)
  const x0 = Math.min(node.box.x, ...groups.map((el) => el.x))
  const x1 = Math.max(node.box.x + node.box.w, ...groups.map((el) => el.x + el.width))
  const box = { ...node.box, x: x0, w: x1 - x0 }
  let bottom = box.y
  // centred rows (every child centred on the row) align centre, without insets
  const centred =
    built.some(({ el }) => el.width < box.w - 4) &&
    built.every(({ el }) => Math.abs(el.x + el.width / 2 - (box.x + box.w / 2)) < 2)
  for (const { c, el } of built) {
    // where it really is: a leaf's own box, a new group's (columns reach real text boxes)
    const real = { x: el.x, y: el.y, w: el.width, h: el.height }
    // a text's top is its ink's (a box drawn taller than its lines hugs them)
    // a text's lines start at its ink; anything else where it was built (a turned card at its own box)
    const top = c.kind === 'leaf' && c.text ? c.box.y : el.y
    // a text keeps its designed width (its container caps it where it is narrower)
    const width = el.type === 'text' ? real.w : Math.min(real.w, box.w)
    // the inset from the stack's start edge: the left, or the right on an rtl page
    const from = ctx.rtl ? box.x + box.w - real.x - real.w : real.x - box.x
    const inset = centred ? 0 : r1(Math.max(0, Math.min(from, box.w - width)))
    const sized = { ...el, width } as CanvasElement
    const margin = { t: r1(top - bottom), r: ctx.rtl ? inset : 0, b: 0, l: ctx.rtl ? 0 : inset }
    // a group narrower than the stack keeps its width (capped by the stack's on narrow screens)
    const narrow = el.layout?.width === 'fill' && width < box.w - 2
    let child = withLayout(sized, narrow ? { margin, width: 'fixed' } : { margin })
    // an app's content reflows with the screen: what spans most of the stack fills it, keeping
    // its insets on both sides
    if (ctx.app && width >= 0.8 * box.w && !centred && el.type !== 'line') {
      const r = r1(Math.max(0, box.x + box.w - real.x - width))
      child = withLayout(child, {
        width: 'fill',
        margin: { ...margin, r: ctx.rtl ? margin.r : r, l: ctx.rtl ? r : margin.l },
      })
    }
    if (inset || margin.t > 40)
      child = over(ctx, child, 'tablet', {
        layout: { margin: { ...NO, t: Math.min(margin.t, 64) } },
      })
    if (inset || margin.t > 24)
      child = over(ctx, child, 'phone', {
        layout: { margin: { ...NO, t: Math.min(margin.t, 40) } },
      })
    kids.push(child)
    bottom = top + heightOf(child, width, ctx.measure)
  }
  let out = wrapper(ctx, box, kids, {
    autoLayout: auto({ align: centred ? 'center' : 'start' }),
    layout: { width: 'fill', height: 'hug' },
  })
  // questions and answers (a FAQ section's, or three or more heading-and-text pairs): an
  // accordion on a phone (Mobile patterns)
  const pairs = accordionPairs(kids)
  const qa =
    pairs.length >= (ctx.faq ? 2 : 3) &&
    pairs.every((p) => p.body.length && p.body.every((b) => b.type === 'text'))
  // every part of the stack is in a pair (a heading and its texts, or a card of them)
  const boxes = kids.filter((k) => !k.layout?.absolute && k.type === 'group').length
  const loose = kids.filter((k) => !k.layout?.absolute && k.type !== 'group').length
  // all cards (each one question) or all loose headings and texts, never a mix
  if (
    qa &&
    ((boxes === pairs.length && loose === 0) ||
      (boxes === 0 && pairs.reduce((a, p) => a + 1 + p.body.length, 0) >= loose))
  )
    out = over(ctx, out, 'phone', { accordion: true })
  // an app's list or grid of similar cards: two to a line on a tablet
  const cards = kids.filter((k) => k.type === 'group' && k.width >= 0.8 * box.w)
  if (ctx.app && cards.length >= 3 && cards.length === kids.length) {
    const hs = cards.map((k) => k.height)
    if (Math.max(...hs) <= 1.3 * Math.min(...hs)) {
      out = setOverride(out, 'tablet', {
        autoLayout: { direction: 'row', wrap: true, gap: 16, lineGap: 16 },
      }) as GroupElement
      out = {
        ...out,
        children: out.children.map((k) =>
          setOverride(k, 'tablet', {
            layout: {
              width: 'fill',
              minWidth: Math.floor((APP.tabletContent - 2 * 24 - 16) / 2) - 1,
              margin: { ...NO },
            },
          }),
        ),
      }
    }
  }
  return out
}

/** columns: fill shares of their design widths; the smallest gap, the rest as margins */
/** the first call to action with a link: a box holding one (its id), else the text */
function primaryCta(sections: CanvasElement[]): string | undefined {
  const linked = (e: CanvasElement): boolean =>
    !!e.link || (e.type === 'group' && e.children.some(linked))
  const cta = (e: CanvasElement): boolean =>
    (e.type === 'text' && e.role === 'cta') || (e.type === 'group' && e.children.some(cta))
  const find = (els: CanvasElement[]): string | undefined => {
    for (const e of els) {
      if (e.type === 'text' && e.role === 'cta' && e.link) return e.id
      // a button: a group whose ground is a shape and which holds the call to action
      if (
        e.type === 'group' &&
        e.autoLayout &&
        cta(e) &&
        linked(e) &&
        e.children.some((c) => c.layout?.absolute && c.type === 'shape') &&
        e.width < 600
      )
        return e.id
      if (e.type === 'group') {
        const f = find(e.children)
        if (f) return f
      }
    }
  }
  return find(sections)
}

/** three or more cards of a kind: groups within 30 % of each other's width and height */
function swipeable(kids: CanvasElement[]): boolean {
  if (kids.length < 3 || !kids.every((k) => k.type === 'group')) return false
  const ws = kids.map((k) => k.width)
  const hs = kids.map((k) => k.height)
  return Math.max(...ws) <= 1.3 * Math.min(...ws) && Math.max(...hs) <= 1.3 * Math.min(...hs)
}

/** the real horizontal extent of the texts in a node (not in scaled art) */
function textSpan(ctx: Ctx, n: RNode): { x0: number; x1: number } | null {
  let out: { x0: number; x1: number } | null = null
  const add = (b: RBox) =>
    (out = out
      ? { x0: Math.min(out.x0, b.x), x1: Math.max(out.x1, b.x + b.w) }
      : { x0: b.x, x1: b.x + b.w })
  const visit = (m: RNode) => {
    if (m.kind === 'leaf' && m.text) add(realBox(ctx, m.id, m.box))
    if (m.kind === 'rows' || m.kind === 'cols') m.children.forEach(visit)
    if (m.kind === 'box' || m.kind === 'group') visit(m.inner)
  }
  visit(n)
  return out
}

/** the linked nav texts in a node, at any depth */
function navLinks(ctx: Ctx, n: RNode): number {
  const of = (el: CanvasElement | undefined): number =>
    !el
      ? 0
      : el.type === 'group'
        ? el.children.reduce((a, c) => a + of(c), 0)
        : el.type === 'text' && el.role === 'nav' && el.link
          ? 1
          : 0
  switch (n.kind) {
    case 'leaf':
      return of(ctx.els.get(n.id)?.el)
    case 'rows':
    case 'cols':
      return n.children.reduce((a, c) => a + navLinks(ctx, c), 0)
    case 'box':
    case 'group':
      return of(ctx.els.get(n.id)?.el) + navLinks(ctx, n.inner)
    case 'canvas':
      return n.ids.reduce((a, id) => a + of(ctx.els.get(id)?.el), 0)
  }
}

function cols(ctx: Ctx, node: Extract<RNode, { kind: 'cols' }>): GroupElement {
  // only the columns of the topbar itself are a bar (a hero in the same section is not)
  const outer = ctx.bar
  const wide = ctx.widen
  ctx.bar = !!outer && navLinks(ctx, node) >= 2 && node.box.h < 160
  ctx.widen = false
  try {
    return colsOf(ctx, node)
  } finally {
    ctx.bar = outer
    ctx.widen = wide
  }
}

function colsOf(ctx: Ctx, node: Extract<RNode, { kind: 'cols' }>): GroupElement {
  const order = [...node.children].sort((a, b) => a.box.x - b.box.x)
  const made = new Map(order.map((c) => [c, build(ctx, c)]))
  // a text column is its real box where that fits between its neighbours, else its ink;
  // anything else is as wide as what was built for it
  const ext: { c: RNode; x0: number; x1: number }[] = []
  order.forEach((c, i) => {
    let x0 = c.box.x
    let x1 = c.box.x + c.box.w
    const el = made.get(c)
    if (el && !(c.kind === 'leaf' && c.text)) {
      x0 = Math.min(x0, el.x)
      x1 = Math.max(x1, el.x + el.width)
      // a column of texts reaches their real boxes as far as its neighbours leave room
      const rs = ctx.app ? null : textSpan(ctx, c)
      if (rs) {
        const lo = ext[i - 1] ? ext[i - 1]!.x1 + 8 : -Infinity
        const hi = order[i + 1] ? order[i + 1]!.box.x - 8 : Infinity
        x0 = Math.min(x0, Math.max(rs.x0, lo))
        x1 = Math.max(x1, Math.min(rs.x1, hi))
      }
    }
    if (c.kind === 'leaf' && c.text) {
      const real = realBox(ctx, c.id, c.box)
      const prev = ext[i - 1]
      const next = order[i + 1]
      const lo = prev ? prev.x1 + 8 : -Infinity
      const hi = next ? next.box.x - 8 : Infinity
      const el = ctx.els.get(c.id)?.el
      const align = el?.type === 'text' ? el.align : 'left'
      if (align === 'center') {
        // a centred text keeps its centre: as wide as its box, or as the room allows, evenly
        const mid = real.x + real.w / 2
        const half = Math.max((x1 - x0) / 2, Math.min(real.w / 2, mid - lo, hi - mid))
        x0 = mid - half
        x1 = mid + half
      } else if (align === 'right') {
        // a right-aligned text keeps its right edge; its box reaches left as far as there is room
        if (real.x + real.w <= hi) x1 = real.x + real.w
        x0 = Math.min(x0, Math.max(real.x, lo))
      } else {
        // a left-aligned text keeps its left edge; its box reaches right as far as there is room
        if (real.x < x0 && real.x >= lo) x0 = real.x
        x1 = Math.max(x1, Math.min(real.x + real.w, hi))
      }
    }
    ext.push({ c, x0, x1 })
  })
  const gaps = ext.slice(1).map((e, i) => e.x0 - ext[i]!.x1)
  const gap = Math.max(0, Math.min(...gaps, Infinity))
  // whole pixels down, so rounding never pushes a wrapping row onto two lines
  const g = Number.isFinite(gap) ? Math.floor(gap) : 0
  // reading order: right to left on an rtl page, so the phone stack starts at the right
  const reading = ctx.rtl ? [...ext].reverse() : ext
  const wide = node.box.w >= 0.5 * ctx.W
  const kids: CanvasElement[] = []
  const spans: { x0: number; x1: number }[] = []
  reading.forEach((e, i) => {
    const el = made.get(e.c)
    if (!el) return
    const extra = i ? (ctx.rtl ? reading[i - 1]!.x0 - e.x1 : e.x0 - reading[i - 1]!.x1) - g : 0
    // an overlap as designed (text partly over art) is a negative margin
    const top = e.c.kind === 'leaf' && e.c.text ? e.c.box.y : el.y
    const margin = { t: r1(top - node.box.y), r: 0, b: 0, l: Math.floor(extra) }
    const m = ctx.rtl ? { ...margin, l: 0, r: margin.l } : margin
    // layout columns share the width; a bar, a button pair or a row of figures keeps its widths
    const share = wide && !ctx.bar
    const rule = el.width <= 8 && el.height > 40
    let child = withLayout({ ...el, width: r1(e.x1 - e.x0) } as CanvasElement, {
      width: share && !rule ? 'fill' : 'fixed',
      ...(share && !rule ? { grow: r1(e.x1 - e.x0) } : {}),
      ...(el.type === 'image' || (el.type === 'group' && el.scaleContent)
        ? { height: 'ratio' as const }
        : {}),
      margin: m,
    })
    if (m.t || m.l || m.r) child = over(ctx, child, 'phone', { layout: { margin: { ...NO } } })
    // a vertical rule between columns has nothing to divide once they stack
    if (rule && share) child = over(ctx, child, 'phone', { hidden: true })
    kids.push(child)
    spans.push(e)
  })
  // a bar is two ends pushed apart at its widest space (a logo left, links right)
  if (ctx.bar && kids.length >= 2) {
    const lead = (k: CanvasElement) => (ctx.rtl ? k.layout?.margin?.r : k.layout?.margin?.l) ?? 0
    let j = 1
    for (let i = 2; i < kids.length; i++) if (lead(kids[i]!) > lead(kids[j]!)) j = i
    {
      const end = (from: number, to: number): CanvasElement => {
        const part = kids.slice(from, to)
        const sp = spans.slice(from, to)
        if (part.length === 1)
          return withLayout(part[0]!, { margin: { ...NO, t: part[0]!.layout?.margin?.t ?? 0 } })
        const x0 = Math.min(...sp.map((e) => e.x0))
        const x1 = Math.max(...sp.map((e) => e.x1))
        const top = Math.min(...part.map((k) => k.y))
        return wrapper(
          ctx,
          { x: x0, y: top, w: x1 - x0, h: Math.max(...part.map((k) => k.y + k.height)) - top },
          part.map((k, i) =>
            i ? k : withLayout(k, { margin: { ...NO, t: k.layout?.margin?.t ?? 0 } }),
          ),
          {
            autoLayout: auto({ direction: 'row', gap: g }),
            layout: { width: 'fixed', height: 'hug' },
          },
        )
      }
      // below desktop the first end (the brand's) takes the room, the other end sits at the far edge
      const first = over(ctx, end(0, j), 'tablet', {
        layout: { width: 'fill', grow: 1, minWidth: 0 },
      })
      return over(
        ctx,
        wrapper(
          ctx,
          { ...node.box, x: ext[0]!.x0, w: ext[ext.length - 1]!.x1 - ext[0]!.x0 },
          [first, over(ctx, end(j, kids.length), 'tablet', { layout: { width: 'hug' } })],
          {
            autoLayout: auto({ direction: 'row', justify: 'space-between' }),
            layout: { width: 'fill', height: 'hug' },
          },
        ),
        'tablet',
        { autoLayout: { align: 'center' } },
      ) as GroupElement
    }
  }
  let out: CanvasElement = wrapper(
    ctx,
    { ...node.box, x: ext[0]!.x0, w: ext[ext.length - 1]!.x1 - ext[0]!.x0 },
    kids,
    {
      autoLayout: auto({
        direction: 'row',
        gap: g,
        ...(wide && !ctx.bar ? {} : { wrap: true, lineGap: 16 }),
      }),
      layout: { width: 'fill', height: 'hug' },
    },
  )
  if (ctx.bar)
    out = over(ctx, out, 'tablet', { autoLayout: { justify: 'space-between', align: 'center' } })
  else if (wide && ctx.faq && kids.length >= 2 && accordionPairs(kids).length === kids.length) {
    // FAQ cards side by side: a stacked accordion on a phone (Mobile patterns)
    out = over(ctx, out, 'phone', {
      autoLayout: { direction: 'column', gap: 0, align: 'stretch' },
      accordion: true,
    })
  } else if (wide && swipeable(kids)) {
    // a row of cards on a phone: a swipe row instead of a long stack (Mobile patterns)
    out = over(ctx, out, 'phone', { autoLayout: { swipe: true, gap: 16, wrap: false } })
    out = {
      ...out,
      children: (out as GroupElement).children.map((k) =>
        over(ctx, k, 'phone', { layout: { margin: { ...NO } } }),
      ),
    } as GroupElement
    if (kids.length >= 4)
      out = over(ctx, out, 'tablet', { autoLayout: { wrap: true, lineGap: 40 } })
  } else if (wide) {
    out = over(ctx, out, 'phone', {
      autoLayout: { direction: 'column', gap: 28, align: 'stretch' },
    })
    // a picture and its text: the picture first once they stack (Mobile patterns)
    const pic = (k: CanvasElement) =>
      k.type === 'image' ||
      (k.type === 'group' &&
        (k.scaleContent || k.children.some((c) => c.type === 'image' && c.layout?.absolute)))
    if (kids.length === 2 && kids.some(pic) && !kids.every(pic))
      out = {
        ...out,
        children: (out as GroupElement).children.map((k) =>
          over(ctx, k, 'phone', { order: pic(k) ? 0 : 1 }),
        ),
      } as GroupElement
    // columns that would be narrower than 300 px on a 768 px tablet stack there already
    const grows = kids.map((k) => k.layout?.grow ?? 0)
    const total = grows.reduce((a, b) => a + b, 0)
    if (
      kids.length < 4 &&
      total &&
      (Math.min(...grows) / total) * (BREAKPOINTS.tablet.preview - 80) < 300
    ) {
      out = over(ctx, out, 'tablet', {
        autoLayout: { direction: 'column', gap: 32, align: 'stretch' },
      })
      out = {
        ...out,
        children: (out as GroupElement).children.map((k) =>
          over(ctx, k, 'tablet', {
            layout: { margin: { ...NO } },
            ...(k.width <= 8 && k.height > 40 ? { hidden: true } : {}),
          }),
        ),
      } as GroupElement
    }
    if (kids.length >= 4)
      out = over(ctx, out, 'tablet', { autoLayout: { wrap: true, lineGap: 40 } })
  }
  if (kids.length >= 4 && wide && !ctx.bar)
    out = {
      ...out,
      children: (out as GroupElement).children.map((k) =>
        // two to a line on a tablet; one on a phone, where the row is a column
        over(
          ctx,
          over(ctx, k, 'tablet', {
            layout: { minWidth: Math.floor((BREAKPOINTS.tablet.preview - 80 - g) / 2) - 2 },
          }),
          'phone',
          { layout: { minWidth: 0 } },
        ),
      ),
    } as GroupElement
  return out as GroupElement
}

/** the links of a nav section, wrapped in a row of their own that collapses below 1024 */
function collapseNav(ctx: Ctx, section: GroupElement): GroupElement {
  const navText = (e: CanvasElement) => e.type === 'text' && e.role === 'nav' && !!e.link
  // a link, or a group around one (a link with its own marker)
  const isLink = (e: CanvasElement): boolean =>
    navText(e) ||
    (e.type === 'group' &&
      e.children.filter(navText).length === 1 &&
      e.children.every((c) => navText(c) || c.type !== 'text'))
  const visit = (g: GroupElement): GroupElement => {
    const links = g.children.filter(isLink)
    if (
      g.autoLayout?.direction === 'row' &&
      links.length >= 2 &&
      links.length === g.children.length
    )
      return over(ctx, g, 'tablet', {
        collapse: true,
        order: 99,
        layout: { width: 'hug', margin: { ...NO } },
      })
    if (g.autoLayout?.direction === 'row' && links.length >= 2) {
      // consecutive links become one row group
      const first = g.children.findIndex(isLink)
      const run: CanvasElement[] = []
      for (let i = first; i < g.children.length && isLink(g.children[i]!); i++)
        run.push(g.children[i]!)
      if (run.length >= 2) {
        const inner = wrapper(
          ctx,
          {
            x: 0,
            y: 0,
            w: run.reduce((a, e) => a + e.width, 0),
            h: Math.max(...run.map((e) => e.height)),
          },
          run.map((e, i) =>
            withLayout(e, {
              width: 'fixed',
              grow: undefined,
              margin: { ...NO, l: i ? (e.layout?.margin?.l ?? 0) : 0 },
            }),
          ),
          {
            autoLayout: auto({ direction: 'row', gap: g.autoLayout.gap }),
            // its share is the run's span: the links, the gap and their extra margins
            layout: {
              ...run[0]!.layout,
              width: 'fill',
              grow: run.reduce(
                (a, e, i) =>
                  a +
                  (e.layout?.grow ?? e.width) +
                  (i
                    ? g.autoLayout!.gap + (e.layout?.margin?.l ?? 0) + (e.layout?.margin?.r ?? 0)
                    : 0),
                0,
              ),
            },
          },
        )
        const kids = [...g.children]
        kids.splice(
          first,
          run.length,
          over(ctx, inner, 'tablet', {
            collapse: true,
            order: 99,
            layout: { width: 'hug', margin: { ...NO } },
          }),
        )
        return endMenu({ ...g, children: kids })
      }
    }
    return endMenu({ ...g, children: g.children.map((c) => (c.type === 'group' ? visit(c) : c)) })
  }
  // an end of the bar with the links' menu and a button: on a phone the button joins the menu
  const has = (e: CanvasElement, roles: string[]): boolean =>
    (!!e.role && roles.includes(e.role)) ||
    (e.type === 'group' && e.children.some((c) => has(c, roles)))
  const endMenu = (g: GroupElement): GroupElement =>
    g.autoLayout?.direction === 'row' &&
    g.id !== section.id &&
    g.children.some((c) => c.responsive?.tablet?.collapse) &&
    g.children.some((c) => !c.responsive?.tablet?.collapse) &&
    !g.children.some((c) => has(c, ['brand', 'logo']))
      ? (over(ctx, g, 'phone', { collapse: true, layout: { width: 'hug' } }) as GroupElement)
      : g
  return visit(section)
}

/**
 * Where a section's ground picture goes below desktop (docs/spec/auto-layout.md, Converter:
 * set-in pictures), from its box, the section's and its texts' (one coordinate space). A
 * picture set in from the section's edges (more than a tenth of it left above, below or
 * beside it) is a picture beside, above or below the text: it joins the flow, `before` the
 * content when it lies above every text, else `after` it; with a text over it (more than half
 * of the text), it is a ground that `cover`s the section. Undefined: a ground as designed.
 */
export function setInPicture(
  pic: RBox,
  section: RBox,
  texts: RBox[],
): 'before' | 'after' | 'cover' | undefined {
  const top = pic.y - section.y
  const below = section.y + section.h - (pic.y + pic.h)
  const start = pic.x - section.x
  const end = section.x + section.w - (pic.x + pic.w)
  if (Math.max(top, below) <= 0.1 * section.h && Math.max(start, end) <= 0.1 * section.w)
    return undefined
  // a text over it: more than half of the text on the picture (an edge overlap is not)
  const over = (t: RBox) => {
    const w = Math.min(t.x + t.w, pic.x + pic.w) - Math.max(t.x, pic.x)
    const h = Math.min(t.y + t.h, pic.y + pic.h) - Math.max(t.y, pic.y)
    return w > 0 && h > 0 && w * h > 0.5 * t.w * t.h
  }
  if (texts.some(over)) return 'cover'
  return texts.every((t) => t.y + t.h / 2 >= pic.y + pic.h) ? 'before' : 'after'
}

/**
 * The tablet override (phone inherits it) of a set-in picture, or of a layer of it (a shape
 * on the same box): in flow at the content's width and the picture's proportions, its
 * layers hidden; or, covering, the section's whole box (`section`: its design size).
 */
export function setInOverride(
  place: 'before' | 'after' | 'cover',
  section: { w: number; h: number },
  layer = false,
): LayoutOverride {
  if (place === 'cover') return { x: 0, y: 0, width: section.w, height: section.h }
  if (layer) return { hidden: true }
  // a ground comes before the content already; a flex `order` before the ground shapes
  // would paint it under them
  return {
    ...(place === 'after' ? { order: 99 } : {}),
    layout: {
      absolute: false,
      width: 'fill',
      height: 'ratio',
      margin: place === 'before' ? { ...NO, b: 24 } : { ...NO, t: 24 },
    },
  }
}

/** the page boxes of the texts in a cut node */
function textBoxes(ctx: Ctx, node: RNode | null, out: RBox[] = []): RBox[] {
  if (!node) return out
  if (node.kind === 'leaf') {
    if (node.text) out.push(node.box)
  } else if (node.kind === 'box' || node.kind === 'group') textBoxes(ctx, node.inner, out)
  else if (node.kind === 'canvas') {
    for (const id of node.ids) {
      const p = ctx.els.get(id)
      if (p?.el.type === 'text') out.push({ x: p.x, y: p.y, w: p.el.width, h: p.el.height })
    }
  } else for (const c of node.children) textBoxes(ctx, c, out)
  return out
}

function section(ctx: Ctx, s: RSection, page: Page): GroupElement {
  const kids: CanvasElement[] = []
  const texts = textBoxes(ctx, s.content)
  // a set-in picture and its place below desktop
  const setIn = new Map<string, 'before' | 'after' | 'cover'>()
  for (const id of s.ground) {
    const p = ctx.els.get(id)
    if (p?.el.type !== 'image') continue
    const place = setInPicture({ x: p.x, y: p.y, w: p.el.width, h: p.el.height }, s.box, texts)
    if (place) setIn.set(id, place)
  }
  for (const id of s.ground) {
    const e = at(ctx, id)
    if (!e) continue
    let k = withLayout(e, { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } })
    const own = setIn.get(id)
    // a layer of a set-in picture: a shape on its box
    const host = own
      ? undefined
      : [...setIn].find(([pid]) => {
          const a = ctx.els.get(pid)!
          const b = ctx.els.get(id)!
          return (
            b.el.type === 'shape' &&
            Math.abs(a.x - b.x) <= 1 &&
            Math.abs(a.y - b.y) <= 1 &&
            Math.abs(a.el.width - b.el.width) <= 1 &&
            Math.abs(a.el.height - b.el.height) <= 1
          )
        })
    const place = own ?? host?.[1]
    if (place) k = over(ctx, k, 'tablet', setInOverride(place, { w: s.box.w, h: s.box.h }, !own))
    kids.push(k)
  }
  for (const b of s.backdrop) {
    const e = at(ctx, b.id)
    if (!e) continue
    let k = withLayout(e, { absolute: true, constraints: { h: 'scale', v: 'scale' } })
    // a large decorative plane would stretch over the text of a taller, narrower section
    if (e.type !== 'image' && b.box.w * b.box.h > 0.1 * s.box.w * s.box.h)
      k = over(ctx, k, 'tablet', { hidden: true })
    // quiet decoration on a phone: ornaments, accents and textures behind the content
    else if (e.deco === 'ornament' || e.deco === 'accent' || e.deco === 'texture')
      k = over(ctx, k, 'phone', { hidden: true })
    kids.push(k)
  }
  ctx.bar = s.nav
  const kind = s.id ? ctx.els.get(s.id)?.el : undefined
  ctx.faq = kind?.type === 'group' && kind.section === 'faq'
  ctx.widen = true
  const body = s.content ? build(ctx, s.content) : null
  ctx.widen = false
  ctx.bar = false
  ctx.faq = false
  const pad: Insets =
    body && s.content
      ? {
          t: r1(s.content.box.y - s.box.y),
          l: r1(Math.max(0, body.x - s.box.x)),
          r: r1(Math.max(0, s.box.x + s.box.w - body.x - body.width)),
          b: 0,
        }
      : { ...NO }
  if (body) {
    // content reaching past the page's edge (a picture bleeding off it) keeps its width and
    // its overhang as a negative margin on the desktop; below it, it fills the section
    const bleed = body.x < s.box.x - 1 || body.x + body.width > s.box.x + s.box.w + 1
    kids.push(
      bleed
        ? over(
            ctx,
            withLayout(body, {
              width: 'fixed',
              margin: { ...NO, l: r1(Math.min(0, body.x - s.box.x)) },
            }),
            'tablet',
            {
              layout: { width: 'fill', margin: { ...NO } },
            },
          )
        : withLayout(body, { width: 'fill' }),
    )
  }
  const own = s.id ? ctx.els.get(s.id)?.el : undefined
  const base: GroupElement =
    own && own.type === 'group'
      ? { ...own, x: s.box.x, y: s.box.y, width: s.box.w, height: s.box.h, children: kids }
      : wrapper(ctx, s.box, kids)
  let g: GroupElement = {
    ...base,
    autoLayout: auto({ padding: pad }),
    layout: {
      width: 'fill',
      height: 'hug',
      minHeight: r1(s.box.h),
      ...(s.gap ? { margin: { ...NO, t: r1(s.gap) } } : {}),
    },
  }
  if (ctx.app) {
    // a bar at the top or bottom of the screen stays there; the rest is the scrolling content,
    // a centred column on a tablet
    const H = ctx.H
    const pin =
      s.box.y <= 4 && s.box.h <= 160
        ? 'top'
        : H && s.box.h <= 160 && s.box.y + s.box.h >= H - 60
          ? 'bottom'
          : undefined
    // a bar keeps its designed height (its ground and the space its device chrome took)
    if (pin) g = { ...g, layout: { ...g.layout, pin } as LayoutChild }
    else
      g = setOverride(g, 'tablet', {
        width: APP.tabletContent,
        layout: { width: 'fixed' },
      }) as GroupElement
  }
  g = over(ctx, g, 'tablet', {
    autoLayout: {
      padding: {
        t: Math.min(pad.t, 64),
        r: Math.min(pad.r, 40),
        b: Math.min(pad.t, 64),
        l: Math.min(pad.l, 40),
      },
    },
    layout: { minHeight: 0 },
  }) as GroupElement
  g = over(ctx, g, 'phone', {
    autoLayout: { padding: { t: Math.min(pad.t, 40), r: 20, b: Math.min(pad.t, 40), l: 20 } },
  }) as GroupElement
  if (s.nav) g = collapseNav(ctx, g)
  void page
  return g
}

/**
 * The ids of a phone status bar drawn in an app screen: what lies within the top 60 px and
 * is a clock (`role: time`) or named for the status bar (status, battery, signal, clock,
 * wifi, notch); a group of them is taken whole.
 */
function statusBar(page: Page, width: number): Set<string> {
  const out = new Set<string>()
  const NAME = /status|battery|signal|clock|wifi|notch/i
  const visit = (els: CanvasElement[], dx: number, dy: number) => {
    for (const el of els) {
      const y = el.y + dy
      const top = y + el.height <= 60
      const named = NAME.test(el.id) || NAME.test(el.name ?? '')
      if (top && el.width < 0.9 * width + 1 && (el.role === 'time' || named)) out.add(el.id)
      else if (top && named && el.type === 'shape') out.add(el.id)
      else if (el.type === 'group') visit(el.children, el.x + dx, y)
    }
  }
  visit(page.elements, 0, 0)
  return out
}

function withoutIds(page: Page, ids: Set<string>): Page {
  const strip = (els: CanvasElement[]): CanvasElement[] =>
    els
      .filter((e) => !ids.has(e.id))
      .map((e) => (e.type === 'group' ? { ...e, children: strip(e.children) } : e))
  return { ...page, elements: strip(page.elements) }
}

/**
 * One group turned to auto layout (the editor's "auto layout" on a selected group): its
 * children cut into rows and columns as the converter does for a section, then laid out at
 * the group's width so its stored geometry stays where it was. The group keeps its id,
 * place, role, link and motion; its children keep theirs; a hive is one no more (the flow lays it out, also after Fix positions).
 */
export function convertGroup(
  { honeycomb: _hive, ...group }: GroupElement,
  measure: MeasureText,
  opts: { rtl?: boolean; designWidth?: number; kind?: LayoutKind; taken?: Iterable<string> } = {},
): GroupElement {
  const at0 = { ...group, x: 0, y: 0 } as GroupElement
  const page: Page = {
    id: group.id,
    background: 'transparent',
    elements: [at0],
    height: group.height,
  }
  const ctx: Ctx = {
    W: group.width,
    els: placedById(page),
    measure,
    rtl: !!opts.rtl,
    app: opts.kind === 'app',
    H: group.height,
    n: 0,
    prefix: group.id,
    taken: idsOf([group], new Set(opts.taken)),
    wrappers: [],
  }
  // hidden children (and descendants) take no place in the flow: they stay where they were
  // drawn, absolute, as the page converter keeps them; the converter never drops an element
  const pinned = (els: CanvasElement[]): CanvasElement[] =>
    els.map((e) => withLayout(e, { absolute: true, constraints: { h: 'left', v: 'top' } }))
  if (!group.children.some((c) => !c.hidden))
    return { ...group, autoLayout: auto({}), children: pinned(group.children) }
  const { node, floaters } = cutChildren(group.children, { rtl: opts.rtl })
  const built = build(ctx, {
    kind: 'group',
    id: group.id,
    box: { x: 0, y: 0, w: group.width, h: group.height },
    inner: node,
    floaters,
  }) as GroupElement
  const relative = (els: CanvasElement[], ox: number, oy: number): CanvasElement[] =>
    els.map((e) => {
      const out = { ...e, x: e.x - ox, y: e.y - oy } as CanvasElement
      if (out.type === 'group') out.children = relative(out.children, e.x, e.y)
      return out
    })
  // laid out at the document's width (its desktop or an app's base), the group at its own width
  const width = Math.max(group.width, opts.designWidth ?? 1440)
  const draft = {
    ...built,
    x: 0,
    y: 0,
    ...(ctx.rtl && built.autoLayout
      ? {
          autoLayout: {
            ...built.autoLayout,
            padding: physicalSides(built.autoLayout.padding, true),
          },
        }
      : {}),
    children: ctx.rtl
      ? logical(relative(built.children, built.x, built.y), ctx.els)
      : relative(built.children, built.x, built.y),
    layout: { width: 'fixed' as const, height: 'hug' as const },
  }
  const laid = relayoutPage({ ...page, elements: [draft], autoLayout: auto({}) }, width, measure, {
    rtl: opts.rtl,
    designWidth: width,
    ...(opts.kind ? { kind: opts.kind } : {}),
  })
  const g = laid.elements[0] as GroupElement
  const kept = idsOf([g], new Set())
  const missing = (els: CanvasElement[]): CanvasElement[] =>
    els.flatMap((e) => (!kept.has(e.id) ? [e] : e.type === 'group' ? missing(e.children) : []))
  const left = missing(group.children).map((e) => {
    const p = ctx.els.get(e.id)!
    return { ...e, x: p.x, y: p.y } as CanvasElement
  })
  const out: GroupElement = { ...g, x: group.x, y: group.y }
  if (left.length) out.children = [...g.children, ...pinned(left)]
  if (group.layout) out.layout = group.layout
  else delete out.layout
  return out
}

interface Conversion {
  page: Page
  /** new wrapper groups' ids */
  wrappers: string[]
  /** reading texts left in scaled art (layout/cut.ts) */
  stuck: string[]
  /** the largest distance (page px) of an element's desktop box from its design box */
  drift: number
  /** the element with that drift */
  worst?: string
  /** every element that moved more than 2 px: id, dx, dy */
  moved: [string, number, number][]
  /** ids that are gone and the element that stands for each (links to them should follow) */
  replaced: Record<string, string>
}

/**
 * The page as auto layout (docs/spec/auto-layout.md, Converter), relaid out at the design
 * width, and how far that moved anything from the design.
 */
export function convertPage(
  page: Page,
  width: number,
  measure: MeasureText,
  opts: { rtl?: boolean; kind?: LayoutKind; landing?: boolean } = {},
): Conversion {
  const height = page.height ?? 0
  // an app's drawn status bar is design chrome: out of the flow, never exported
  const chrome = opts.kind === 'app' ? statusBar(page, width) : new Set<string>()
  const flowPage = chrome.size ? withoutIds(page, chrome) : page
  const cut = responsiveLayout(flowPage, width, height, { rtl: opts.rtl })
  // the top bar reaches the top of the screen, over the band the status bar was drawn in
  const s0 = cut.sections[0]
  if (chrome.size && s0 && s0.box.y > 0) {
    s0.box = { ...s0.box, y: 0, h: s0.box.h + s0.box.y }
    s0.gap = 0
  }
  const ctx: Ctx = {
    W: width,
    els: placedById(page),
    measure,
    rtl: !!opts.rtl,
    app: opts.kind === 'app',
    H: height,
    n: 0,
    prefix: page.id,
    taken: idsOf(page.elements, new Set([page.id])),
    wrappers: [],
  }
  ctx.sections = cut.sections
  let sections = cut.sections.map((s) => section(ctx, s, page))
  // a section made of bands keeps its own group (its id, role, motion and link targets)
  // around its band sections
  for (const [parent, parts] of Object.entries(cut.split)) {
    const own = ctx.els.get(parent)
    const idx = sections.map((g, i) => (parts.includes(g.id) ? i : -1)).filter((i) => i >= 0)
    if (!own || own.el.type !== 'group' || !idx.length) continue
    const kids = idx.map((i) => sections[i]!)
    const top = Math.min(...kids.map((k) => k.y))
    const bottomY = Math.max(...kids.map((k) => k.y + k.height))
    const outer: GroupElement = {
      ...(own.el as GroupElement),
      x: 0,
      y: top,
      width,
      height: bottomY - top,
      children: kids,
      autoLayout: auto({}),
      layout: { width: 'fill', height: 'hug' },
    }
    sections = [...sections.slice(0, idx[0]!), outer, ...sections.slice(idx[idx.length - 1]! + 1)]
  }
  if (chrome.size && sections[0]) {
    // the chrome rides on the top bar, placed as designed
    const top = sections[0]
    const marks = [...chrome]
      .map((id) => at(ctx, id))
      .filter((e): e is CanvasElement => !!e)
      .map((e) => ({
        ...withLayout(e, { absolute: true, constraints: { h: 'left', v: 'top' } }),
        chrome: 'status-bar' as const,
      }))
    sections[0] = { ...top, children: [...marks, ...top.children] }
  }
  // built at page coordinates; stored children are relative to their group
  const relative = (els: CanvasElement[], ox: number, oy: number): CanvasElement[] =>
    els.map((e) => {
      const out = { ...e, x: e.x - ox, y: e.y - oy } as CanvasElement
      if (out.type === 'group') out.children = relative(out.children, e.x, e.y)
      return out
    })
  // art running down the page: behind the sections, at its edge, gone below desktop
  const strips = cut.art
    .map((a) => at(ctx, a.id))
    .filter((e): e is CanvasElement => !!e)
    .map((e) => {
      // a page-wide one is the page's ground: over the whole page, at every width
      if (e.width >= 0.9 * width)
        return withLayout(e, { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } })
      const side = e.x + e.width / 2 > width / 2 ? 'right' : 'left'
      return over(
        ctx,
        withLayout(e, { absolute: true, constraints: { h: side, v: 'top' } }),
        'tablet',
        { hidden: true },
      )
    })
  let draft: Page = {
    ...page,
    elements: ctx.rtl
      ? logical(relative([...strips, ...sections], 0, 0), ctx.els)
      : relative([...strips, ...sections], 0, 0),
    autoLayout: auto({}),
  }
  // an app screen's tablet layout centres its content column
  if (ctx.app) draft = setOverride(draft, 'tablet', { autoLayout: { align: 'center' } })
  // a landing page's call to action in a sticky bar on a phone (Mobile patterns)
  if (opts.landing && !ctx.app) {
    const id = primaryCta(
      sections.slice(0, 3).filter((g) => !cut.sections[sections.indexOf(g)]?.nav),
    )
    if (id) draft = setOverride(draft, 'phone', { ctaBar: id })
  }
  const screen = ctx.app ? { viewportHeight: page.height ?? height } : {}
  const out = relayoutPage(draft, width, measure, { rtl: opts.rtl, kind: opts.kind, ...screen })
  // how far the converted desktop is from the design: elements' left, top and width
  const { boxes } = resolveLayout(out, width, measure, {
    designWidth: width,
    rtl: opts.rtl,
    kind: opts.kind,
    ...screen,
  })
  let drift = 0
  let worst: string | undefined
  const moved: [string, number, number][] = []
  const ink = new Map<string, RBox>()
  const visit = (n: RNode | null) => {
    if (!n) return
    if (n.kind === 'leaf') ink.set(n.id, n.box)
    if (n.kind === 'rows' || n.kind === 'cols') n.children.forEach(visit)
    if (n.kind === 'box' || n.kind === 'group') visit(n.inner)
  }
  for (const s of cut.sections) visit(s.content)
  for (const [id, b] of ink) {
    const r = boxes.get(id)
    const p = ctx.els.get(id)
    if (!r || !p || r.hidden) continue
    // a text is where its lines are: left, centre or right by its alignment
    const al = p.el.type === 'text' ? p.el.align : 'left'
    const anchor = (x: number, w: number) =>
      al === 'center' ? x + w / 2 : al === 'right' ? x + w : x
    const dx =
      p.el.type === 'text'
        ? Math.min(
            Math.abs(anchor(r.x, r.width) - anchor(p.x, p.el.width)),
            Math.abs(anchor(r.x, r.width) - anchor(b.x, b.w)),
          ) * Math.sign(anchor(r.x, r.width) - anchor(p.x, p.el.width))
        : r.x - p.x
    const dy = r.y - (p.el.type === 'text' ? b.y : p.y)
    const d = Math.max(Math.abs(dx), Math.abs(dy))
    if (d > 2) moved.push([id, Math.round(dx), Math.round(dy)])
    if (d > drift) {
      drift = d
      worst = id
    }
  }
  // nothing is ever dropped: every element of the page is in the converted page (or stands
  // replaced by a band that took its place)
  const ids = (els: CanvasElement[], to = new Set<string>()): Set<string> => {
    for (const e of els) {
      to.add(e.id)
      if (e.type === 'group') ids(e.children, to)
    }
    return to
  }
  let kept = ids(out.elements)
  // hidden elements, and anything the cut left out, stay on the page where they were drawn
  // (absolute, at their place as designed): the converter never drops an element
  const missing = (els: CanvasElement[]): CanvasElement[] =>
    els.flatMap((e) =>
      !kept.has(e.id) && !cut.replaced[e.id] ? [e] : e.type === 'group' ? missing(e.children) : [],
    )
  const extra = missing(page.elements)
    .map((e) => at(ctx, e.id))
    .filter((e): e is CanvasElement => !!e)
    .map((e) => withLayout(e, { absolute: true, constraints: { h: 'left', v: 'top' } }))
  if (extra.length) {
    out.elements = [...out.elements, ...relative(extra, 0, 0)]
    kept = ids(out.elements)
  }
  const lost = [...ids(page.elements)].filter((id) => !kept.has(id) && !cut.replaced[id])
  if (lost.length)
    throw new Error(
      `the conversion would drop ${lost.length} elements (${lost.slice(0, 3).join(', ')})`,
    )
  return {
    page: out,
    wrappers: ctx.wrappers,
    stuck: cut.stuck,
    drift,
    moved,
    replaced: cut.replaced,
    ...(worst ? { worst } : {}),
  }
}
