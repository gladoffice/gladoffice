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
import { convertGroup } from '../../layout/convert'
import type { LayoutKind } from '../../layout/breakpoints'
import { scaleInternals } from '../../utils/resize'

/** the page itself (`null`) or one of its elements */
export type TargetId = string | null

/** the page with element `id` replaced by `fn(el)`; the same page when nothing changed */
function updateIn(page: Page, id: string, fn: (el: CanvasElement) => CanvasElement): Page {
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

const isPage = (x: GroupElement | Page): x is Page => 'elements' in x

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

/**
 * A switch's value to write at a width: on is `true`; off is `false` below desktop, so it
 * turns off what the breakpoint would inherit (removing the field, Reset, inherits it), and
 * nothing at desktop, the element's own field.
 */
export const switchValue = (on: boolean, bp: Width): boolean | undefined =>
  on ? true : bp === 'desktop' ? undefined : false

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

/**
 * Turns a group's auto layout on, converted by the engine's converter for that group
 * (`convertGroup`, auto-layout.md › Converter), or off (the stored boxes stay).
 */
export function setAutoLayout(
  page: Page,
  id: string,
  on: boolean,
  measure: MeasureText,
  opts: { rtl?: boolean; kind?: LayoutKind; designWidth?: number } = {},
): Page {
  return updateIn(page, id, (el) => {
    if (el.type !== 'group' || !!el.autoLayout === on) return el
    // new wrappers never take an id already on the page (one left by an earlier conversion)
    if (on) return convertGroup(el, measure, { ...opts, taken: pageIds(page) })
    const out = { ...el }
    delete out.autoLayout
    return out
  })
}

/** every element id on the page, and the page's */
function pageIds(page: Page): Set<string> {
  const out = new Set([page.id])
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      out.add(el.id)
      if (el.type === 'group') visit(el.children)
    }
  }
  visit(page.elements)
  return out
}

/** auto layout somewhere on the page (else a relayout has nothing to do) */
function hasAutoLayout(page: Page): boolean {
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
export function relayoutChanged(
  page: Page,
  width: number,
  measure: MeasureText,
  opts: { kind?: LayoutKind; designHeight?: number } = {},
): Page {
  // a pass that resizes a group moves the absolute children measured from its stored box on
  // the next: settle it now, so that a later edit moves nothing it did not touch
  let out = page
  for (let i = 0; i < 3; i++) {
    const next = relayoutOnce(out, width, measure, opts)
    if (next === out) break
    out = next
  }
  return out
}

function relayoutOnce(
  page: Page,
  width: number,
  measure: MeasureText,
  opts: { kind?: LayoutKind; designHeight?: number },
): Page {
  if (!hasAutoLayout(page)) return page
  // an app's stored design is its base (its phone): resolved as an app, never with a
  // website's breakpoints, whose phone would take the app's tablet overrides
  const { boxes, height } = resolveLayout(page, width, measure, {
    designWidth: width,
    ...(opts.kind ? { kind: opts.kind } : {}),
    ...(opts.designHeight !== undefined ? { designHeight: opts.designHeight } : {}),
  })
  const visit = (els: CanvasElement[], ox: number, oy: number): CanvasElement[] => {
    let out: CanvasElement[] | null = null
    els.forEach((el, i) => {
      const b = boxes.get(el.id)
      if (!b || b.hidden) return
      let next = el
      const [x, y, w, h] = [r2(b.x - ox), r2(b.y - oy), r2(b.width), r2(b.height)]
      if (moved(el.x, x) || moved(el.y, y) || moved(el.width, w) || moved(el.height, h))
        next = { ...el, x, y, width: w, height: h }
      // scaled art drawn at a new design size: its content scales with it (the stored
      // group is the reference the art is drawn from at every other width)
      if (el.type === 'group' && el.scaleContent && el.width && moved(el.width, w)) {
        // a plain copy (stored data is JSON; it may be a reactive proxy)
        const art = { ...el, children: JSON.parse(JSON.stringify(el.children)) } as GroupElement
        scaleInternals(art, w / el.width)
        next = { ...(next as GroupElement), children: art.children }
      }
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
 * `layout.pin` (auto-layout.md): the viewport's top or bottom, or `stay`, its own spot.
 */
type Pin = NonNullable<LayoutChild['pin']>

export const pinOf = (el: CanvasElement): Pin | undefined => el.layout?.pin

/** the layout patch that pins an element (null: it scrolls with the page) */
export const pinPatch = (pin: Pin | null): Partial<LayoutChild> => ({ pin: pin ?? undefined })

// ───────────────────────── mobile patterns (auto-layout.md, Mobile patterns)

/** a page's sticky call to action on phone (an element id) */
export const ctaBarOf = (page: Page): string | undefined => page.responsive?.phone?.ctaBar

/** sets (or clears) a page's sticky call to action on phone */
export const setCtaBar = (page: Page, id: string | null): Page =>
  writeAt(page, null, 'phone', { ctaBar: id ?? undefined })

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
