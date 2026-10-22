// SPDX-License-Identifier: Apache-2.0
// What the Layout popover, the width preview and the auto-layout keys write
// (docs/spec/editors.md, Auto layout and breakpoints; the model is docs/spec/auto-layout.md).
// Pure: pages in, pages out; unchanged elements keep their identity.
import type {
  AutoLayout,
  Breakpoint,
  CanvasElement,
  GroupElement,
  LayoutChild,
  LayoutOverride,
  Page,
} from '../../types'
import { effectiveElement, overrideAt, setOverride, type Width } from '../../layout/breakpoints'
import { resolveLayout, type MeasureText } from '../../layout/resolve'

/** the page itself (`null`) or one of its elements */
export type TargetId = string | null

/** the page with element `id` replaced by `fn(el)`; the same page when nothing changed */
export function updateIn(page: Page, id: string, fn: (el: CanvasElement) => CanvasElement): Page {
  let changed = false
  const visit = (els: CanvasElement[]): CanvasElement[] => {
    let out: CanvasElement[] | null = null
    els.forEach((el, i) => {
      let next = el
      if (el.id === id) next = fn(el)
      else if (el.type === 'group') {
        const kids = visit(el.children)
        if (kids !== el.children) next = { ...el, children: kids }
      }
      if (next !== el) {
        out ??= els.slice()
        out[i] = next
        changed = true
      }
    })
    return out ?? els
  }
  const elements = visit(page.elements)
  return changed ? { ...page, elements } : page
}

/** the group (or the page) whose list holds `id`, and that list */
export function parentOf(
  page: Page,
  id: string,
): { parent: GroupElement | Page; list: CanvasElement[] } | null {
  const visit = (
    owner: GroupElement | Page,
    els: CanvasElement[],
  ): { parent: GroupElement | Page; list: CanvasElement[] } | null => {
    for (const el of els) {
      if (el.id === id) return { parent: owner, list: els }
      if (el.type === 'group') {
        const hit = visit(el, el.children)
        if (hit) return hit
      }
    }
    return null
  }
  return visit(page, page.elements)
}

export const isPage = (x: GroupElement | Page): x is Page => 'elements' in x

/** an element laid out by its parent's auto layout (not taken out of it) */
export function inAutoLayout(page: Page, id: string, bp: Width = 'desktop'): boolean {
  const hit = parentOf(page, id)
  if (!hit || !autoLayoutOf(hit.parent, bp)) return false
  const el = hit.list.find((e) => e.id === id)!
  return !effectiveElement(el, bp).layout?.absolute
}

/** a group's or a page's auto layout as it is at a breakpoint */
export function autoLayoutOf(owner: GroupElement | Page, bp: Width): AutoLayout | undefined {
  if (isPage(owner)) {
    if (!owner.autoLayout) return undefined
    const o = overrideAt(owner.responsive, bp).autoLayout
    return o ? { ...owner.autoLayout, ...o } : owner.autoLayout
  }
  if (owner.type !== 'group' || !owner.autoLayout) return undefined
  return (effectiveElement(owner, bp) as GroupElement).autoLayout
}

/** an object with `undefined` fields dropped; `undefined` when nothing is left */
function compact<T extends object>(o: T): T | undefined {
  const out = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
  return Object.keys(out).length ? out : undefined
}

/** desktop: the patch written into the element's own fields */
function writeOwn<T extends CanvasElement | Page>(el: T, patch: LayoutOverride): T {
  const out = { ...el } as T & Record<string, unknown>
  for (const [k, v] of Object.entries(patch) as [keyof LayoutOverride, unknown][]) {
    if (k === 'order' || k === 'collapse') continue
    if (k === 'layout') {
      const layout = compact({ ...(out.layout as LayoutChild | undefined), ...(v as object) })
      if (layout) out.layout = layout
      else delete out.layout
    } else if (k === 'autoLayout') {
      if (out.autoLayout)
        out.autoLayout = { ...(out.autoLayout as AutoLayout), ...compact(v as object) }
    } else if (k === 'fontSize' || k === 'align') {
      if ((el as CanvasElement).type === 'text' && v !== undefined)
        (out as Record<string, unknown>)[k] = v
    } else if (k === 'hidden') {
      if (v) out.hidden = true
      else delete out.hidden
    } else if (v !== undefined) (out as Record<string, unknown>)[k] = v
  }
  return out
}

/**
 * `patch` written for the element (or the page, `id` null) at a width: at desktop into
 * its own fields, at tablet or phone into that breakpoint's override (`setOverride`).
 */
export function writeAt(page: Page, id: TargetId, bp: Width, patch: LayoutOverride): Page {
  const write = <T extends CanvasElement | Page>(el: T): T =>
    bp === 'desktop' ? writeOwn(el, patch) : setOverride(el, bp, patch)
  return id === null ? write(page) : updateIn(page, id, write)
}

/** a field path of an override: `width`, `hidden`, `layout.width`, `autoLayout.gap` … */
export type FieldPath = string

/** the fields this breakpoint itself overrides (not those it inherits) */
export function overriddenFields(el: CanvasElement | Page, bp: Breakpoint): Set<FieldPath> {
  const own = el.responsive?.[bp]
  const out = new Set<FieldPath>()
  if (!own) return out
  for (const [k, v] of Object.entries(own)) {
    if (v === undefined) continue
    if ((k === 'layout' || k === 'autoLayout') && v && typeof v === 'object')
      for (const [f, x] of Object.entries(v)) {
        if (x !== undefined) out.add(`${k}.${f}`)
      }
    else out.add(k)
  }
  return out
}

/** removes one field of a breakpoint's override */
export function resetField(page: Page, id: TargetId, bp: Breakpoint, path: FieldPath): Page {
  const [k, f] = path.split('.') as [keyof LayoutOverride, string | undefined]
  const patch = (f ? { [k]: { [f]: undefined } } : { [k]: undefined }) as LayoutOverride
  const reset = <T extends CanvasElement | Page>(el: T): T => {
    if (!el.responsive?.[bp]) return el
    // setOverride keeps what the patch leaves; an undefined field is dropped
    return setOverride(el, bp, patch)
  }
  return id === null ? reset(page) : updateIn(page, id, reset)
}

/** removes the element's whole override at a breakpoint */
export function resetElement(page: Page, id: TargetId, bp: Breakpoint): Page {
  const reset = <T extends CanvasElement | Page>(el: T): T => {
    if (!el.responsive?.[bp]) return el
    const responsive = { ...el.responsive }
    delete responsive[bp]
    const out = { ...el }
    if (Object.keys(responsive).length) out.responsive = responsive
    else delete out.responsive
    return out
  }
  return id === null ? reset(page) : updateIn(page, id, reset)
}

/** shows or hides the element at a breakpoint */
export function setHiddenAt(page: Page, id: string, bp: Breakpoint, hidden: boolean): Page {
  const hit = parentOf(page, id)
  const el = hit?.list.find((e) => e.id === id)
  if (!el) return page
  // shown where it would be shown anyway: no override (absent and false are the same)
  const inherited =
    (bp === 'phone' ? overrideAt(el.responsive, 'tablet').hidden : undefined) ?? !!el.hidden
  return writeAt(page, id, bp, { hidden: hidden === inherited ? undefined : hidden })
}

/** the sort key of a sibling at a width: its `order` there, else its array index */
const orderKey = (el: CanvasElement, index: number, bp: Width): number =>
  bp === 'desktop' ? index : (overrideAt(el.responsive, bp).order ?? index)

/**
 * Moves an element `delta` places among its auto-layout siblings (skipping those hidden or
 * absolute there). Desktop: in its group's list. Tablet or phone: `order` written for the
 * siblings whose place changed; an `order` equal to the inherited one is dropped.
 */
export function reorder(page: Page, id: string, delta: number, bp: Width): Page {
  const hit = parentOf(page, id)
  if (!hit || !delta) return page
  const list = hit.list
  const seq = list
    .map((el, i) => ({ el, i, key: orderKey(el, i, bp) }))
    .sort((a, b) => a.key - b.key || a.i - b.i)
  const movable = (x: { el: CanvasElement }) => {
    const e = effectiveElement(x.el, bp)
    const hidden =
      bp === 'desktop' ? !!e.hidden : (overrideAt(x.el.responsive, bp).hidden ?? !!e.hidden)
    return !hidden && !e.layout?.absolute
  }
  const visible = seq.filter(movable)
  const at = visible.findIndex((x) => x.el.id === id)
  const to = at + delta
  if (at < 0 || to < 0 || to >= visible.length) return page
  const from = seq.findIndex((x) => x.el.id === id)
  const target = seq.indexOf(visible[to]!)
  const next = seq.slice()
  const [moved] = next.splice(from, 1)
  next.splice(target, 0, moved!)

  if (bp === 'desktop') {
    const els = next.map((x) => x.el)
    if (isPage(hit.parent)) return { ...page, elements: els }
    return updateIn(page, hit.parent.id, (g) => ({ ...(g as GroupElement), children: els }))
  }
  let out = page
  next.forEach((x, pos) => {
    if (x.key === pos) return
    // what it inherits: tablet's order at phone, else the array index
    const inherited = bp === 'phone' ? (overrideAt(x.el.responsive, 'tablet').order ?? x.i) : x.i
    out = writeAt(out, x.el.id, bp, { order: pos === inherited ? undefined : pos })
  })
  return out
}

// ───────────────────────── turning auto layout on and off

const median = (xs: number[]) => {
  if (!xs.length) return 0
  const s = xs.slice().sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}
const r0 = (n: number) => Math.max(0, Math.round(n))

/**
 * Auto layout read from a group's children as they stand (docs/spec/editors.md, Layout
 * popover): side by side → row, else column; gap the median space between them; padding
 * the group's inset around them; align their common edge. The children come in their
 * main-axis order.
 */
export function inferAutoLayout(group: GroupElement): {
  autoLayout: AutoLayout
  children: CanvasElement[]
} {
  const kids = group.children.filter((c) => !c.hidden && !c.layout?.absolute)
  const rest = group.children.filter((c) => !kids.includes(c))
  if (!kids.length)
    return {
      autoLayout: {
        direction: 'column',
        gap: 0,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'start',
        justify: 'start',
      },
      children: group.children,
    }
  const minX = Math.min(...kids.map((c) => c.x))
  const minY = Math.min(...kids.map((c) => c.y))
  const maxR = Math.max(...kids.map((c) => c.x + c.width))
  const maxB = Math.max(...kids.map((c) => c.y + c.height))
  const spreadX = maxR - minX - Math.max(...kids.map((c) => c.width))
  const spreadY = maxB - minY - Math.max(...kids.map((c) => c.height))
  const row = spreadX > spreadY
  const sorted = kids.slice().sort((a, b) => (row ? a.x - b.x : a.y - b.y))
  const gaps = sorted
    .slice(1)
    .map((c, i) =>
      row ? c.x - (sorted[i]!.x + sorted[i]!.width) : c.y - (sorted[i]!.y + sorted[i]!.height),
    )
  const same = (f: (c: CanvasElement) => number) =>
    kids.every((c) => Math.abs(f(c) - f(kids[0]!)) <= 1)
  const align: AutoLayout['align'] =
    kids.length === 1
      ? 'start'
      : row
        ? same((c) => c.y)
          ? 'start'
          : same((c) => c.y + c.height / 2)
            ? 'center'
            : same((c) => c.y + c.height)
              ? 'end'
              : 'start'
        : same((c) => c.x)
          ? 'start'
          : same((c) => c.x + c.width / 2)
            ? 'center'
            : same((c) => c.x + c.width)
              ? 'end'
              : 'start'
  return {
    autoLayout: {
      direction: row ? 'row' : 'column',
      gap: r0(median(gaps)),
      padding: { t: r0(minY), r: r0(group.width - maxR), b: r0(group.height - maxB), l: r0(minX) },
      align,
      justify: 'start',
    },
    // in-flow children in their main-axis order; the others keep their place after them
    children: [...sorted, ...rest],
  }
}

/** turns a group's auto layout on (inferred from its children) or off (stored boxes stay) */
export function setAutoLayout(page: Page, id: string, on: boolean): Page {
  return updateIn(page, id, (el) => {
    if (el.type !== 'group' || !!el.autoLayout === on) return el
    if (!on) {
      const out = { ...el }
      delete out.autoLayout
      return out
    }
    const { autoLayout, children } = inferAutoLayout(el)
    return { ...el, autoLayout, children, layout: { ...el.layout, height: 'hug' } }
  })
}

/** auto layout somewhere on the page (else a relayout has nothing to do) */
export function hasAutoLayout(page: Page): boolean {
  if (page.autoLayout) return true
  const visit = (els: CanvasElement[]): boolean =>
    els.some((el) => el.type === 'group' && (!!el.autoLayout || visit(el.children)))
  return visit(page.elements)
}

const moved = (a: number, b: number) => Math.abs(a - b) > 0.01
const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * The page with its stored geometry set to its layout at the document's width, changing
 * only the boxes that moved (auto-layout.md, Principles 1). The same page when none did.
 */
export function relayoutChanged(page: Page, width: number, measure: MeasureText): Page {
  if (!hasAutoLayout(page)) return page
  const { boxes, height } = resolveLayout(page, width, measure, { designWidth: width })
  const visit = (els: CanvasElement[], ox: number, oy: number): CanvasElement[] => {
    let out: CanvasElement[] | null = null
    els.forEach((el, i) => {
      const b = boxes.get(el.id)
      if (!b || b.hidden) return
      let next = el
      const [x, y, w, h] = [r2(b.x - ox), r2(b.y - oy), r2(b.width), r2(b.height)]
      if (moved(el.x, x) || moved(el.y, y) || moved(el.width, w) || moved(el.height, h))
        next = { ...el, x, y, width: w, height: h }
      if (el.type === 'group' && !el.scaleContent) {
        const kids = visit(el.children, b.x, b.y)
        if (kids !== el.children) next = { ...(next as GroupElement), children: kids }
      }
      if (next !== el) {
        out ??= els.slice()
        out[i] = next
      }
    })
    return out ?? els
  }
  const elements = visit(page.elements, 0, 0)
  const h = page.autoLayout ? Math.round(height) : page.height
  if (elements === page.elements && h === page.height) return page
  return { ...page, elements, ...(page.autoLayout ? { height: h } : {}) }
}

// ───────────────────────── fixed when scrolling

/**
 * Where an element stays while the page scrolls (Figma's "Fix position when scrolling"):
 * `layout.pin` (auto-layout.md, Apps): the viewport's top or bottom; `stay`, its own spot
 * (a floating button), is proposed and not yet in the model (the .glad parser drops it).
 */
export type Pin = NonNullable<LayoutChild['pin']> | 'stay'

export const pinOf = (el: CanvasElement): Pin | undefined => el.layout?.pin as Pin | undefined

/** the layout patch that pins an element (null: it scrolls with the page) */
export const pinPatch = (pin: Pin | null): Partial<LayoutChild> =>
  ({ pin: pin ?? undefined }) as Partial<LayoutChild>

// ───────────────────────── mobile patterns (auto-layout.md, Mobile patterns)

/**
 * The patterns' override fields (`lineHeight`, `accordion`, a page's `ctaBar`), the row's
 * `autoLayout.swipe` and a picture's `layout.ratio`. Typed here until types.ts has them.
 */
export type PatternOverride = LayoutOverride & {
  lineHeight?: number
  accordion?: boolean
  ctaBar?: string
  autoLayout?: Partial<AutoLayout> & { swipe?: boolean }
  layout?: Partial<LayoutChild> & { ratio?: number }
}

/** a page's sticky call to action on phone (an element id) */
export const ctaBarOf = (page: Page): string | undefined =>
  (page.responsive?.phone as PatternOverride | undefined)?.ctaBar

/** sets (or clears) a page's sticky call to action on phone */
export const setCtaBar = (page: Page, id: string | null): Page =>
  writeAt(page, null, 'phone', { ctaBar: id ?? undefined } as PatternOverride)

/**
 * The crop pan that makes the point clicked at (`fx`, `fy`, fractions of the picture's box)
 * its focal point: the picture covers its box, so `object-position` keeps that point of the
 * picture at the same fraction of any box it is cropped into.
 */
export function focalFromClick(
  img: {
    width: number
    height: number
    cropX: number
    cropY: number
    cropScale?: number
    naturalAspect?: number
  },
  fx: number,
  fy: number,
): { cropX: number; cropY: number } {
  const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000
  const na = img.naturalAspect
  if (!na || !img.width || !img.height) return { cropX: clamp(fx), cropY: clamp(fy) }
  const imgW = Math.max(img.width, img.height * na) * (img.cropScale ?? 1)
  const imgH = imgW / na
  const ovX = imgW - img.width
  const ovY = imgH - img.height
  return {
    cropX: clamp((fx * img.width + img.cropX * ovX) / imgW),
    cropY: clamp((fy * img.height + img.cropY * ovY) / imgH),
  }
}
