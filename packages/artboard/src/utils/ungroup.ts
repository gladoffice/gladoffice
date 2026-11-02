// SPDX-License-Identifier: Apache-2.0
/**
 * Ungroup that keeps the design (docs/spec/editors.md, Group and ungroup): a group at any
 * depth gives way to its children in its parent's list, and every element is drawn where it
 * was — at the design width and, for websites and apps, at each breakpoint's preview width.
 *
 * - The group's place, turn and opacity are composed into each child.
 * - In a parent with auto layout, a group in the flow is replaced in the flow: its children
 *   take its slot, with margins that keep them where the group's layout put them (a stack of
 *   the same direction, nothing wrapping or reordered); otherwise one child (the anchor) keeps
 *   the slot and the rest become absolute children of the parent.
 * - What differs at a breakpoint is written into that breakpoint's override (margins, a
 *   fixed size, an absolute child's box), so tablet and phone keep their layout.
 * - The group's effects and link go to the children that have none, as the PowerPoint export
 *   does; an effect that plays on the group's members gives each child its part.
 */
import type {
  ArtboardDocument,
  Breakpoint,
  CanvasElement,
  ElementAnimation,
  GroupElement,
  Insets,
  LayoutChild,
  LayoutOverride,
  AutoLayout,
  Page,
  TextElement,
} from '../types'
import { current, isDraft } from 'immer'
import { resolveKind } from '../export/html/kind'
import { defaultConstraints, resolveLayout, type MeasureText, type Resolved } from '../layout/resolve'
import {
  APP,
  BREAKPOINTS,
  effectiveElement,
  effectivePage,
  overrideAt,
  setOverride,
  type Width,
} from '../layout/breakpoints'
import { storedMeasure } from '../components/responsive/measure'
import { rotatePoint } from './geometry'
import { effectsOf } from '../animation/effects'
import { checkWidths, compareDrawn, drawnAt, relaid } from './ungroup-check'
import { isRtlDocument, physicalSides } from '../layout/direction'
import { memberParts, pageContext } from '../animation/timeline'

export type UngroupDoc = Pick<ArtboardDocument, 'id' | 'template' | 'motion' | 'width' | 'height' | 'kind' | 'pages'>

interface Box {
  x: number
  y: number
  w: number
  h: number
}

const NO: Insets = { t: 0, r: 0, b: 0, l: 0 }
const r2 = (n: number) => Math.round(n * 100) / 100
const sameBox = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05 && Math.abs(a.w - b.w) < 0.05 && Math.abs(a.h - b.h) < 0.05

/** where an element sits: its list, the group holding it (null: the page) and its index */
function locate(page: Page, id: string): { list: CanvasElement[]; parent: GroupElement | null; index: number } | null {
  const visit = (list: CanvasElement[], parent: GroupElement | null): ReturnType<typeof locate> => {
    for (const [index, el] of list.entries()) {
      if (el.id === id) return { list, parent, index }
      if (el.type === 'group') {
        const hit = visit(el.children, el)
        if (hit) return hit
      }
    }
    return null
  }
  return visit(page.elements, null)
}

const holds = (g: GroupElement, id: string): boolean =>
  g.children.some((c) => c.id === id || (c.type === 'group' && holds(c, id)))

const folds = (el: CanvasElement) =>
  (['tablet', 'phone'] as const).some((bp) => el.responsive?.[bp]?.collapse || el.responsive?.[bp]?.accordion)

/**
 * The group is a menu or an accordion at a breakpoint, or inside one: its children are
 * the menu's links or the accordion's questions and answers, so it keeps its structure.
 */
export function inMenuOrAccordion(page: Page, id: string): boolean {
  const visit = (els: CanvasElement[], inside: boolean): boolean | null => {
    for (const el of els) {
      const here = inside || folds(el)
      if (el.id === id) return here
      if (el.type === 'group') {
        const hit = visit(el.children, here)
        if (hit !== null) return hit
      }
    }
    return null
  }
  return !!visit(page.elements, false)
}

/** the widths a breakpoint is drawn at in the editor's preview (docs/spec/auto-layout.md) */
function breakpointWidths(doc: UngroupDoc): [Breakpoint, number][] {
  const kind = resolveKind(doc as ArtboardDocument)
  if (kind === 'site') return [['tablet', BREAKPOINTS.tablet.preview], ['phone', BREAKPOINTS.phone.preview]]
  // the editor's Tablet preview (components/responsive/preview.svelte.ts)
  if (kind === 'app') return [['tablet', 768]]
  return []
}

const isHiddenAt = (el: CanvasElement, bp: Width) =>
  bp === 'desktop' ? !!el.hidden : (overrideAt(el.responsive, bp).hidden ?? !!el.hidden)

const inFlow = (el: CanvasElement) => !el.layout?.absolute && el.layout?.pin !== 'stay'

/** a child's box in its parent group's frame, the group's turn composed in */
function composed(child: Box, group: Box, rotation: number): Box {
  if (!rotation) return { ...child, x: group.x + child.x, y: group.y + child.y }
  const c = { x: group.x + child.x + child.w / 2, y: group.y + child.y + child.h / 2 }
  const m = rotatePoint(c, { x: group.x + group.w / 2, y: group.y + group.h / 2 }, rotation)
  return { ...child, x: m.x - child.w / 2, y: m.y - child.h / 2 }
}

/** the page's box at a width: an app on a wide window is a phone-wide column in the middle */
function pageBox(doc: UngroupDoc, width: number, height: number): Box {
  const app = resolveKind(doc as ArtboardDocument) === 'app' && width >= APP.desktopFrom
  return app ? { x: (width - APP.maxWidth) / 2, y: 0, w: APP.maxWidth, h: height } : { x: 0, y: 0, w: width, h: height }
}

/**
 * A width with no override of its own where the stored design is laid out again (a
 * website's desktop range, an app's larger phones): placed children take the constraints
 * that put them there best.
 */
function baseWidth(doc: UngroupDoc): number | null {
  const kind = resolveKind(doc as ArtboardDocument)
  // the editor's Laptop and Large phone previews (components/responsive/preview.svelte.ts)
  if (kind === 'site') return BREAKPOINTS.tablet.below
  if (kind === 'app') return 430
  return null
}

type HMode = 'left' | 'right' | 'center' | 'left-right' | 'scale'
type VMode = 'top' | 'bottom' | 'center' | 'top-bottom' | 'scale'

/** where a constraint mode puts an offset and size (layout/resolve.ts placeByConstraints) */
function along(mode: string, off: number, size: number, pd: number, dd: number): [number, number] {
  if (mode === 'right' || mode === 'bottom') return [pd - (dd - off), size]
  if (mode === 'left-right' || mode === 'top-bottom') return [off, Math.max(0, pd - (dd - size))]
  if (mode === 'center') return [pd / 2 + (off + size / 2 - dd / 2) - size / 2, size]
  if (mode === 'scale') return dd ? [(off / dd) * pd, (size / dd) * pd] : [off, size]
  return [off, size]
}

/**
 * The constraints that put a child stored at `own` (in a parent designed `design`) where
 * `want` is when the parent is `parent` (all in the parent's frame); left and top on a tie.
 */
function fitConstraints(own: Box, design: { w: number; h: number }, parent: { w: number; h: number }, want: Box) {
  const best = <M extends string>(modes: M[], off: number, size: number, pd: number, dd: number, at: number, len: number): M => {
    let pick = modes[0]!
    let err = Infinity
    for (const m of modes) {
      const [a, l] = along(m, off, size, pd, dd)
      const e = Math.abs(a - at) + Math.abs(a + l - (at + len))
      if (e < err - 0.05) [pick, err] = [m, e]
    }
    return pick
  }
  return {
    h: best<HMode>(['left', 'left-right', 'right', 'center', 'scale'], own.x, own.w, parent.w, design.w, want.x, want.w),
    v: best<VMode>(['top', 'top-bottom', 'bottom', 'center', 'scale'], own.y, own.h, parent.h, design.h, want.y, want.h),
  }
}

/**
 * One width's view of the ungrouped group's neighbourhood, in the parent's frame: the
 * parent's box and effective auto layout, the group's box and margin, and each child's box
 * where it is drawn (its target), with whether it is shown.
 */
interface View {
  bp: Width
  /** the box resolution at this width (absent: the stored design) */
  boxes?: Map<string, Resolved>
  parent: Box
  al?: AutoLayout
  group: Box
  groupMargin: Insets
  groupShown: boolean
  targets: Map<string, Box>
  shown: Set<string>
  /** the parent's in-flow children's boxes and margins at this width (row cross size) */
  flow: { box: Box; margin: Insets }[]
  /** the group is drawn scaled here (inside scaled art): its children follow the scale */
  scaled: boolean
  /** the parent is a group (else the page) */
  inGroup: boolean
  /** a right-to-left page: margins' `l` is the right side (`physicalSides`) */
  rtl: boolean
}

function storedView(page: Page, parent: GroupElement | null, g: GroupElement, doc: UngroupDoc): View {
  const pbox: Box = parent
    ? { x: 0, y: 0, w: parent.width, h: parent.height }
    : { x: 0, y: 0, w: doc.width, h: page.height ?? doc.height }
  const al = parent ? parent.autoLayout : page.autoLayout
  const gbox: Box = { x: g.x, y: g.y, w: g.width, h: g.height }
  const targets = new Map<string, Box>()
  const shown = new Set<string>()
  for (const c of g.children) {
    targets.set(c.id, composed({ x: c.x, y: c.y, w: c.width, h: c.height }, gbox, g.rotation))
    if (!c.hidden && !g.hidden) shown.add(c.id)
  }
  const siblings = parent ? parent.children : page.elements
  const flow = siblings
    .filter((s) => !s.hidden && inFlow(s))
    .map((s) => ({ box: { x: s.x, y: s.y, w: s.width, h: s.height }, margin: s.layout?.margin ?? NO }))
  return {
    bp: 'desktop',
    parent: pbox,
    ...(al ? { al } : {}),
    group: gbox,
    groupMargin: g.layout?.margin ?? NO,
    groupShown: !g.hidden,
    rtl: isRtlDocument(doc),
    targets,
    shown,
    flow,
    scaled: false,
    inGroup: !!parent,
  }
}

function resolvedView(
  page: Page,
  parent: GroupElement | null,
  g: GroupElement,
  doc: UngroupDoc,
  bp: Width,
  width: number,
  measure: MeasureText,
): View {
  const kind = resolveKind(doc as ArtboardDocument) === 'app' ? 'app' : 'site'
  const { boxes, height } = resolveLayout(page, width, measure, {
    designWidth: doc.width,
    designHeight: doc.height,
    kind,
    rtl: isRtlDocument(doc),
  })
  const at = (id: string): Box => {
    const b = boxes.get(id)
    return b ? { x: b.x, y: b.y, w: b.width, h: b.height } : { x: 0, y: 0, w: 0, h: 0 }
  }
  const p0 = parent ? at(parent.id) : pageBox(doc, width, height)
  const rel = (b: Box): Box => ({ ...b, x: b.x - p0.x, y: b.y - p0.y })
  const gb = boxes.get(g.id)
  const gbox = rel(at(g.id))
  const targets = new Map<string, Box>()
  const shown = new Set<string>()
  for (const c of g.children) {
    const cb = rel(at(c.id))
    targets.set(c.id, composed({ ...cb, x: cb.x - gbox.x, y: cb.y - gbox.y }, gbox, g.rotation))
    if (boxes.get(c.id) && !boxes.get(c.id)!.hidden) shown.add(c.id)
  }
  const al = parent ? effectiveElement(parent, bp).autoLayout : effectivePage(page, bp).autoLayout
  const siblings = parent ? parent.children : page.elements
  const flow = siblings
    .filter((s) => boxes.get(s.id) && !boxes.get(s.id)!.hidden && inFlow(effectiveElement(s, bp)))
    .map((s) => ({ box: rel(at(s.id)), margin: effectiveElement(s, bp).layout?.margin ?? NO }))
  const pScaled = parent ? (boxes.get(parent.id)?.scale ?? 1) !== 1 || !!parent.scaleContent : false
  return {
    bp,
    boxes,
    parent: p0,
    ...(al ? { al } : {}),
    group: gbox,
    groupMargin: effectiveElement(g, bp).layout?.margin ?? NO,
    rtl: isRtlDocument(doc),
    groupShown: !!gb && !gb.hidden,
    targets,
    shown,
    flow,
    scaled: pScaled || (gb?.scale ?? 1) !== 1,
    inGroup: !!parent,
  }
}

/**
 * The anchor's margins: its outer box is the group's outer box, so the parent's flow, its
 * lines and its alignment place it as they placed the group.
 */
function slotMargins(v: View, id: string): Insets | null {
  if (!v.shown.has(id)) return null
  const t = v.targets.get(id)!
  const g = v.group
  const gm = physicalSides(v.groupMargin, v.rtl)
  const drawn = {
    t: r2(t.y - g.y + gm.t),
    l: r2(t.x - g.x + gm.l),
    b: r2(g.y + g.h + gm.b - (t.y + t.h)),
    r: r2(g.x + g.w + gm.r - (t.x + t.w)),
  }
  return physicalSides(drawn, v.rtl)
}

const zero = (m: Insets) => !m.t && !m.r && !m.b && !m.l

/** writes `patch` at a width: the stored design at desktop, else the breakpoint's override */
function write(el: CanvasElement, bp: Width, patch: LayoutOverride): CanvasElement {
  if (bp !== 'desktop') return setOverride(el, bp, patch)
  const { layout, ...rest } = patch
  const out = { ...el, ...rest } as CanvasElement
  if (layout) {
    const merged = { ...(el.layout ?? {}), ...layout }
    for (const k of Object.keys(merged) as (keyof typeof merged)[]) if (merged[k] === undefined) delete merged[k]
    if (merged.margin && zero(merged.margin)) delete merged.margin
    if (Object.keys(merged).length) out.layout = merged
    else delete out.layout
  }
  return out
}

/**
 * The group's effects and link for its children that have none of their own (as the
 * PowerPoint export hands them over): the first takes each effect as it was and the others
 * start with it; an effect that plays on the members gives each child its own part, at its
 * start (docs/spec/motion.md, 9.13).
 */
function handOver(doc: UngroupDoc, page: Page, g: GroupElement, children: CanvasElement[]): CanvasElement[] {
  const effects = effectsOf(g)
  if (!effects.length && !g.link) return children
  const takers = new Set(children.filter((c) => !effectsOf(c).length).map((c) => c.id))
  const plays = new Map<string, ElementAnimation[]>()
  const add = (id: string, a: ElementAnimation) => plays.set(id, [...(plays.get(id) ?? []), a])
  const ctx = pageContext(doc, page)
  for (const a of effects) {
    const parts = memberParts(g, a, ctx).filter((m) => takers.has(m.id))
    if (parts.length) {
      // in the order they start; a click's parts stay on its click (one order)
      parts.sort((x, y) => x.at - y.at)
      let prev = 0
      parts.forEach((m, i) => {
        const own: ElementAnimation = {
          ...m.a,
          delay: i === 0 ? a.delay + Math.round(m.at) : Math.max(0, Math.round(m.at - prev)),
          ...(a.trigger === 'click' ? {} : { order: a.order + (i + 1) / 1000 }),
        }
        prev = m.at
        add(m.id, own)
      })
      continue
    }
    let first = true
    for (const c of children) {
      if (!takers.has(c.id)) continue
      const own: ElementAnimation = { ...a }
      if (!first) {
        own.delay = 0
        delete own.sync
      }
      first = false
      add(c.id, own)
    }
  }
  return children.map((c) => {
    let out = c
    const list = plays.get(c.id)
    if (list?.length) {
      out = { ...out, animation: list[0] } as CanvasElement
      if (list.length > 1) out.animations = list.slice(1)
      else delete out.animations
    }
    if (g.link && !c.link) out = { ...out, link: g.link } as CanvasElement
    return out
  })
}

/** references to the group (effects following it, page links to it) move to `to` (copies) */
function retarget(page: Page, from: string, to: string) {
  const fix = (els: CanvasElement[]): CanvasElement[] => {
    let changed = false
    const next = els.map((el) => {
      let out = el
      const swap = (a: ElementAnimation): ElementAnimation =>
        a.sync === from ? { ...a, sync: to } : a
      if (el.animation && swap(el.animation) !== el.animation) out = { ...out, animation: swap(el.animation) } as CanvasElement
      if (el.animations?.some((a) => swap(a) !== a)) out = { ...out, animations: el.animations.map(swap) } as CanvasElement
      if (el.link && 'page' in el.link && el.link.element === from) out = { ...out, link: { ...el.link, element: to } } as CanvasElement
      if (out.type === 'group') {
        const kids = fix(out.children)
        if (kids !== out.children) out = { ...out, children: kids }
      }
      if (out !== el) changed = true
      return out
    })
    return changed ? next : els
  }
  const elements = fix(page.elements)
  if (elements !== page.elements) page.elements = elements
  for (const bp of ['tablet', 'phone'] as const)
    if (page.responsive?.[bp]?.ctaBar === from) page.responsive = { ...page.responsive, [bp]: { ...page.responsive[bp], ctaBar: to } }
}

// ───────────────────────── Fix positions (remove auto layout, keep the boxes)

/** a child's flow-only fields (margin, grow, absolute), at every width */
export function stripFlow(c: CanvasElement): CanvasElement {
  const clean = <T extends { margin?: unknown; grow?: unknown; absolute?: unknown }>(l: T | undefined): T | undefined => {
    if (!l) return l
    const out = { ...l }
    delete out.margin
    delete out.grow
    delete out.absolute
    return Object.keys(out).length ? out : undefined
  }
  const out = { ...c } as CanvasElement
  const layout = clean(c.layout)
  if (layout) out.layout = layout
  else delete out.layout
  if (c.responsive) {
    const responsive = { ...c.responsive }
    for (const bp of ['tablet', 'phone'] as const) {
      const o = responsive[bp]
      if (!o?.layout) continue
      const l = clean(o.layout)
      const next: LayoutOverride = { ...o }
      if (l) next.layout = l
      else delete next.layout
      if (Object.keys(next).length) responsive[bp] = next
      else delete responsive[bp]
    }
    if (Object.keys(responsive).length) out.responsive = responsive
    else delete out.responsive
  }
  return out
}

/** the page with element `id` replaced by `els` (copies along the way down) */
function replaced(page: Page, id: string, els: CanvasElement[]): Page {
  const swap = (list: CanvasElement[]): CanvasElement[] =>
    list.flatMap((e) =>
      e.id === id ? els : e.type === 'group' && holds(e, id) ? [{ ...e, children: swap(e.children) }] : [e],
    )
  return { ...page, elements: swap(page.elements) }
}

const layoutKind = (doc: UngroupDoc) => (resolveKind(doc as ArtboardDocument) === 'app' ? 'app' : 'site')

/**
 * Fix positions (docs/spec/editors.md, Group and ungroup): a group with auto layout (any
 * depth; an immer draft or a plain page, in place) loses its auto layout and its children keep
 * the boxes the layout gave them — the stored design at the design width, and each
 * breakpoint's box written into that breakpoint's override (placed from the top left), the
 * group's own size with them. Ids, effects and the paint order stay. False (nothing done)
 * when `id` is not such a group, or when it is a menu or an accordion at a breakpoint.
 */
export function fixPositions(doc: UngroupDoc, target: Page, id: string, measure: MeasureText = storedMeasure): boolean {
  const page = isDraft(target) ? (current(target) as Page) : target
  const at = locate(page, id)
  const g = at?.list[at.index]
  if (!at || !g || g.type !== 'group' || !g.autoLayout) return false
  if (inMenuOrAccordion(page, id)) return false
  const widths = breakpointWidths(doc)
  const resolveAt = (p: Page, w: number) =>
    resolveLayout(p, w, measure, {
      designWidth: doc.width,
      designHeight: doc.height,
      kind: layoutKind(doc),
      rtl: isRtlDocument(doc),
    }).boxes
  const before = widths.map(([, w]) => resolveAt(page, w))
  let out = { ...g, children: g.children.map(stripFlow) } as GroupElement
  delete out.autoLayout
  if (out.responsive) {
    const responsive = { ...out.responsive }
    for (const bp of ['tablet', 'phone'] as const) {
      if (!responsive[bp]?.autoLayout) continue
      const o = { ...responsive[bp] }
      delete o.autoLayout
      if (Object.keys(o).length) responsive[bp] = o
      else delete responsive[bp]
    }
    if (Object.keys(responsive).length) out.responsive = responsive
    else delete out.responsive
  }
  // its children's constraints: the ones that keep them in place where no override can
  const base = baseWidth(doc)
  if (base !== null) {
    const was = resolveAt(page, base)
    const gb = was.get(g.id)
    const ga = resolveAt(replaced(page, id, [out]), base).get(g.id)
    if (gb && ga && !gb.hidden && gb.scale === 1) {
      const design = { w: out.width, h: out.height }
      out = {
        ...out,
        children: out.children.map((c) => {
          const t = was.get(c.id)
          if (!t || t.hidden || c.layout?.pin === 'stay') return c
          const want: Box = { x: t.x - ga.x, y: t.y - ga.y, w: t.width, h: t.height }
          const con = fitConstraints({ x: c.x, y: c.y, w: c.width, h: c.height }, design, { w: ga.width, h: ga.height }, want)
          const now = c.layout?.constraints ?? defaultConstraints(c, design)
          if (con.h === now.h && con.v === now.v) return c
          return { ...c, layout: { ...(c.layout ?? {}), constraints: con } } as CanvasElement
        }),
      }
    }
  }
  widths.forEach(([bp, w], i) => {
    const was = before[i]!
    const gb = was.get(g.id)
    // hidden, or drawn as part of scaled art (which follows the stored design): nothing to keep
    if (!gb || gb.hidden || gb.scale !== 1) return
    let boxes = resolveAt(replaced(page, id, [out]), w)
    let ga = boxes.get(g.id)!
    if (Math.abs(ga.width - gb.width) >= 0.05 || Math.abs(ga.height - gb.height) >= 0.05) {
      out = write(out, bp, { width: r2(gb.width), height: r2(gb.height) }) as GroupElement
      boxes = resolveAt(replaced(page, id, [out]), w)
      ga = boxes.get(g.id)!
    }
    const kids = out.children.map((c) => {
      const t = was.get(c.id)
      const now = boxes.get(c.id)
      if (!t || t.hidden || !now || now.hidden) return c
      const want: Box = { x: t.x - gb.x, y: t.y - gb.y, w: t.width, h: t.height }
      if (sameBox(want, { x: now.x - ga.x, y: now.y - ga.y, w: now.width, h: now.height })) return c
      return write(c, bp, {
        x: r2(want.x),
        y: r2(want.y),
        width: r2(want.w),
        height: r2(want.h),
        layout: { constraints: { h: 'left', v: 'top' } },
      })
    })
    out = { ...out, children: kids }
  })
  const place = locate(target, id)!
  place.list[place.index] = out
  return true
}

// ───────────────────────── Ungroup

/**
 * Ungroup one group of `page` (any depth; an immer draft or a plain object) in place.
 * Returns its children's ids, or null when `id` is not a group or must stay one.
 */
function ungroupOne(doc: UngroupDoc, target: Page, id: string, measure: MeasureText): string[] | null {
  // tried on a plain copy and kept only when every element is drawn where it was at every
  // checked width: a case the steps below do not foresee leaves the group as it is
  const before = isDraft(target) ? (current(target) as Page) : target
  const trial = JSON.parse(JSON.stringify(before)) as Page
  const freed = ungroupTrial(doc, trial, id, measure)
  if (!freed || movesAnything(doc as ArtboardDocument, before, trial)) return null
  target.elements = trial.elements
  if (JSON.stringify(trial.responsive) !== JSON.stringify(before.responsive)) target.responsive = trial.responsive
  return freed
}

/** whether the page drawn after an edit differs from before it, at any checked width */
function movesAnything(doc: ArtboardDocument, before: Page, after: Page): boolean {
  const a = relaid(doc, before)
  const b = relaid(doc, after)
  return checkWidths(doc).some((w) => compareDrawn(drawnAt(doc, a, w), drawnAt(doc, b, w), w).length > 0)
}

/** Ungroup on a plain page in place (Fix positions first); null when the group must stay */
function ungroupTrial(doc: UngroupDoc, target: Page, id: string, measure: MeasureText): string[] | null {
  const found = locate(target, id)
  const g0 = found?.list[found.index]
  if (!g0 || g0.type !== 'group' || inMenuOrAccordion(target, id)) return null
  // a stack first gives its children their laid-out boxes (Fix positions)
  if (g0.autoLayout && !fixPositions(doc, target, id, measure)) return null
  return ungroupFixed(doc, target, id, measure)
}

/**
 * A child can keep the group's slot in its parent's flow at a width when its drawn box fits
 * the parent's line there: a fixed box is never drawn wider than its parent (the CSS export's
 * `max-width: 100%`; a column's also less the box's own side insets), and a swipe row draws
 * each of its children at the swipe width.
 */
function fitsSlot(v: View, c: CanvasElement): boolean {
  const t = v.targets.get(c.id)
  const m = slotMargins(v, c.id)
  if (!t || !m || !v.al) return true
  const pad = v.al.padding ?? NO
  const line = v.parent.w - pad.l - pad.r
  // a swipe row draws every child at the swipe width: only a child as wide as the group fits
  if (v.al.direction === 'row' && v.al.swipe) return Math.abs(t.w - v.group.w) < 0.5
  // a minimum width wins over the parent's (CSS min-width over max-width)
  if ((effectiveElement(c, v.bp).layout?.minWidth ?? 0) >= t.w - 0.5) return true
  const room = v.al.direction === 'row' ? line : line - Math.max(0, m.l) - Math.max(0, m.r)
  return t.w <= room + 0.5
}

/** Ungroup a group without auto layout (Fix positions has run); null when it must stay */
function ungroupFixed(doc: UngroupDoc, target: Page, id: string, measure: MeasureText): string[] | null {
  // the layout is read from a plain copy (an immer draft is slow to read through)
  const page = isDraft(target) ? (current(target) as Page) : target
  const at = locate(page, id)
  const g = at?.list[at.index]
  if (!at || !g || g.type !== 'group') return null
  const { parent } = at
  const group = (page === target ? JSON.parse(JSON.stringify(g)) : g) as GroupElement
  const views: View[] = [storedView(page, parent, group, doc)]
  const widths = breakpointWidths(doc)
  for (const [bp, w] of widths) views.push(resolvedView(page, parent, group, doc, bp, w, measure))
  const parentAuto = !!views[0]!.al
  /** the group is in its parent's flow at a width (it may be placed at one and flow at another) */
  const flowsAt = (v: View) => !!v.al && inFlow(effectiveElement(group, v.bp))
  const groupInFlow = views.some(flowsAt)

  // the design: each child placed in the parent's frame, turned and faded with the group
  let children: CanvasElement[] = group.children.map((c) => {
    const t = views[0]!.targets.get(c.id)!
    const out = {
      ...c,
      x: r2(t.x),
      y: r2(t.y),
      rotation: ((c.rotation + group.rotation) % 360 + 360) % 360,
      opacity: c.opacity * group.opacity,
    } as CanvasElement
    if (group.hidden) out.hidden = true
    // scaled art draws its children as designed: their own overrides never showed
    if (group.scaleContent) delete out.responsive
    // a child of scaled art keeps scaling with the art's width
    if (group.scaleContent && out.type === 'group' && !out.autoLayout) out.scaleContent = true
    return out
  })

  // which children keep the group's slot in the parent's flow
  const flowIds: string[] = []
  if (groupInFlow) {
    // shown wherever the group is, if any is; then the largest
    const seen = (c: CanvasElement) => views.filter((v) => v.groupShown && v.shown.has(c.id)).length
    const area = (c: CanvasElement) => (c.hidden ? -1 : c.width * c.height)
    // and that fits the slot at every width the group flows at (scaled art blown up at a
    // breakpoint can be far wider than its parent)
    const live = views.filter((v) => !v.scaled && v.groupShown && flowsAt(v))
    // a wrapping row breaks its lines at a fill child's minimum width: only a child that spans
    // the group at every width can stay fill and break where the group did
    const wraps = live.some((v) => v.al!.direction === 'row' && v.al!.wrap && effectiveElement(group, v.bp).layout?.width === 'fill')
    const spansAt = (v: View, c: CanvasElement) => {
      const t = v.targets.get(c.id)
      return !v.shown.has(c.id) || (!!t && Math.abs(t.x - v.group.x) < 0.5 && Math.abs(t.w - v.group.w) < 0.5)
    }
    const fits = (c: CanvasElement) => live.every((v) => fitsSlot(v, c) && (!wraps || spansAt(v, c)))
    const anchor = [...group.children].sort((a, b) => seen(b) - seen(a) || area(b) - area(a)).find(fits)
    if (anchor) flowIds.push(anchor.id)
    else if (group.children.length) return null
  }
  const flowSet = new Set(flowIds)
  children = children.map((c) => {
    if (!parentAuto) return c
    if (flowSet.has(c.id)) {
      // the anchor takes the group's slot: its place in the order and its pin too
      const layout = { ...(c.layout ?? {}) }
      delete layout.absolute
      delete layout.constraints
      delete layout.grow
      if (group.layout?.absolute) layout.absolute = true
      if (group.layout?.constraints) layout.constraints = group.layout.constraints
      if (group.layout?.pin) layout.pin = group.layout.pin
      // an anchor that spans the group fills the slot as the group did
      const t = views[0]!.targets.get(c.id)!
      const g0 = views[0]!.group
      for (const [axis, at, len] of [['width', 'x', 'w'], ['height', 'y', 'h']] as const)
        if (Math.abs(t[at] - g0[at]) < 0.5 && Math.abs(t[len] - g0[len]) < 0.5 && group.layout?.[axis] === 'fill') {
          layout[axis] = 'fill'
          if (axis === 'width') {
            if (group.layout.grow !== undefined) layout.grow = group.layout.grow
            if (group.layout.minWidth !== undefined) layout.minWidth = group.layout.minWidth
            if (group.layout.maxWidth !== undefined) layout.maxWidth = group.layout.maxWidth
          }
        }
      let out = { ...c, layout } as CanvasElement
      // its own order was among the group's children: the group's is the one that counts now
      if (out.responsive)
        out = {
          ...out,
          responsive: Object.fromEntries(
            Object.entries(out.responsive).map(([bp, o]) => [bp, (({ order: _, ...rest }) => rest)(o!)]),
          ),
        } as CanvasElement
      for (const bp of ['tablet', 'phone'] as const) {
        const order = group.responsive?.[bp]?.order
        if (order !== undefined) out = setOverride(out, bp, { order })
        // a fill anchor that spans the group there takes its share and its limits too
        const own = group.responsive?.[bp]?.layout
        const v = views.find((x) => x.bp === bp)
        const tb = v?.targets.get(c.id)
        const spans = !!v && !!tb && Math.abs(tb.x - v.group.x) < 0.5 && Math.abs(tb.w - v.group.w) < 0.5
        if (layout.width === 'fill' && own && spans) {
          const share = Object.fromEntries(
            (['width', 'grow', 'minWidth', 'maxWidth'] as const).flatMap((k) => (own[k] === undefined ? [] : [[k, own[k]]])),
          )
          if (Object.keys(share).length) out = setOverride(out, bp, { layout: share })
        }
        // in the flow, or placed, as the group was at each width
        const want = !!effectiveElement(group, bp).layout?.absolute
        if (!!effectiveElement(out, bp).layout?.absolute !== want) out = setOverride(out, bp, { layout: { absolute: want } })
      }
      return out
    }
    return { ...c, layout: { ...(c.layout ?? {}), absolute: true } } as CanvasElement
  })

  // placed children: the constraints that keep them in place where no override can
  const base = baseWidth(doc)
  if (base !== null) {
    const bv = resolvedView(page, parent, group, doc, 'desktop', base, measure)
    const design = parent ? { w: parent.width, h: parent.height } : { w: doc.width, h: page.height ?? doc.height }
    if (!bv.scaled && bv.groupShown && !parent?.scaleContent)
      children = children.map((c) => {
        const want = bv.targets.get(c.id)
        if (flowSet.has(c.id) || !want || !bv.shown.has(c.id) || c.layout?.pin === 'stay') return c
        const con = fitConstraints({ x: c.x, y: c.y, w: c.width, h: c.height }, design, bv.parent, want)
        const was = c.layout?.constraints ?? defaultConstraints(c, design)
        if (con.h === was.h && con.v === was.v) return c
        return { ...c, layout: { ...(c.layout ?? {}), constraints: con } } as CanvasElement
      })
  }

  // a row's fill children keep their width (the group shared its own space among them)
  const byId = () => new Map(children.map((c) => [c.id, c]))
  const set = (c: CanvasElement) => {
    children = children.map((x) => (x.id === c.id ? c : x))
  }
  /** the page with the children in the group's place (a copy along the way down) */
  const spliced = (): Page => {
    const swap = (els: CanvasElement[]): CanvasElement[] =>
      els.flatMap((e) =>
        e.id === group.id ? children : e.type === 'group' && holds(e, group.id) ? [{ ...e, children: swap(e.children) }] : [e],
      )
    return { ...page, elements: swap(page.elements) }
  }

  for (const v of views) {
    if (v.bp !== 'desktop' && v.scaled) continue
    if (v.bp !== 'desktop') {
      // hidden with the group at this width
      for (const c of group.children) {
        // scaled art's children never showed their own overrides
        const hidden = !v.groupShown || (group.scaleContent ? !!c.hidden : isHiddenAt(c, v.bp))
        const now = byId().get(c.id)!
        if (isHiddenAt(now, v.bp) !== hidden) set(write(now, v.bp, { hidden }))
      }
    }
    if (!v.groupShown) continue
    if (flowIds.length && flowsAt(v)) {
      const m = slotMargins(v, flowIds[0]!)
      if (m) {
        let c = write(byId().get(flowIds[0]!)!, v.bp, { layout: { margin: m } })
        // a row shares its free space among fill children: an anchor narrower than the group
        // keeps its width (one that spans it takes the group's share, its limits and its wrap)
        const t = v.targets.get(c.id)!
        const spans = Math.abs(t.x - v.group.x) < 0.5 && Math.abs(t.w - v.group.w) < 0.5
        if (v.al!.direction === 'row' && !spans && (effectiveElement(c, v.bp).layout?.width ?? 'fixed') === 'fill')
          c = write(c, v.bp, { width: r2(t.w), layout: { width: 'fixed' } })
        set(c)
      }
    }
  }

  // the anchor's width limits hold the width it is drawn at (limits taken from the group
  // may not fit a breakpoint where it does not span the group)
  if (flowIds.length)
    for (const v of views) {
      const t = v.targets.get(flowIds[0]!)
      if (v.bp === 'desktop' || v.scaled || !v.groupShown || !flowsAt(v) || !t || !v.shown.has(flowIds[0]!)) continue
      const c = byId().get(flowIds[0]!)!
      const l = effectiveElement(c, v.bp).layout
      const limits: Partial<LayoutChild> = {}
      if (l?.minWidth !== undefined && l.minWidth > t.w + 0.05) limits.minWidth = r2(t.w)
      if (l?.maxWidth !== undefined && l.maxWidth < t.w - 0.05) limits.maxWidth = r2(t.w)
      if (Object.keys(limits).length) set(write(c, v.bp, { layout: limits }))
    }

  // sizes and absolute boxes: checked against the layout once the children are in place
  for (const v of views) {
    if (v.scaled || !v.groupShown) continue
    // at the design width only the anchor can differ (absolute children keep their boxes)
    if (v.bp === 'desktop' && !flowIds.length) continue
    const width = v.bp === 'desktop' ? doc.width : widths.find(([bp]) => bp === v.bp)![1]
    const kind = resolveKind(doc as ArtboardDocument) === 'app' ? 'app' : 'site'
    const { boxes, height } = resolveLayout(spliced(), width, measure, {
      designWidth: doc.width,
      designHeight: doc.height,
      kind,
      rtl: isRtlDocument(doc),
    })
    const p0 = parent ? boxes.get(parent.id) : { x: 0, y: 0, width, height }
    if (!p0) continue
    for (const c0 of group.children) {
      const t = v.targets.get(c0.id)
      const b = boxes.get(c0.id)
      if (!t || !b || b.hidden || !v.shown.has(c0.id)) continue
      if (v.bp === 'desktop' && !(flowSet.has(c0.id) && flowsAt(v))) continue
      const now: Box = { x: b.x - p0.x, y: b.y - p0.y, w: b.width, h: b.height }
      if (sameBox(now, t)) continue
      let c = byId().get(c0.id)!
      if (flowSet.has(c.id) && flowsAt(v)) {
        // in the flow: the size it was drawn at
        const patch: LayoutOverride = {}
        const sizing: Partial<LayoutChild> = {}
        if (Math.abs(now.w - t.w) >= 0.05) {
          patch.width = r2(t.w)
          sizing.width = 'fixed'
        }
        if (Math.abs(now.h - t.h) >= 0.05) {
          patch.height = r2(t.h)
          sizing.height = 'fixed'
        }
        if (Object.keys(sizing).length) c = write(c, v.bp, { ...patch, layout: sizing })
      } else {
        c = write(c, v.bp, {
          x: r2(t.x),
          y: r2(t.y),
          width: r2(t.w),
          height: r2(t.h),
          layout: { constraints: { h: 'left', v: 'top' } },
        })
      }
      // scaled art drawn at its own size: its type at the size it was drawn
      const k = v.boxes?.get(c0.id)?.scale ?? 1
      if (k !== 1 && c.type === 'text') c = write(c, v.bp, { fontSize: r2((c0 as TextElement).fontSize * k) })
      set(c)
    }
  }
  // scaled art's type at every width the art was drawn scaled
  if (group.scaleContent)
    for (const v of views) {
      if (v.bp === 'desktop' || !v.groupShown) continue
      for (const c0 of group.children) {
        const k = v.boxes?.get(c0.id)?.scale ?? 1
        const c = byId().get(c0.id)!
        if (k !== 1 && c.type === 'text' && effectiveElement(c, v.bp).fontSize === (c0 as TextElement).fontSize)
          set(write(c, v.bp, { fontSize: r2((c0 as TextElement).fontSize * k) }))
      }
    }

  children = handOver(doc, page, group, children)
  const place = locate(target, id)!
  place.list.splice(place.index, 1, ...children)
  if (children[0]) retarget(target, group.id, children[0].id)
  return children.map((c) => c.id)
}

/**
 * Ungroup the groups among `ids` (any depth): their children take each group's place, and
 * every element stays where it is drawn. Returns the freed children's ids.
 */
export function ungroupInPlace(doc: UngroupDoc, page: Page, ids: string[], measure: MeasureText = storedMeasure): string[] {
  const freed: string[] = []
  for (const id of ids) freed.push(...(ungroupOne(doc, page, id, measure) ?? []))
  return freed
}
