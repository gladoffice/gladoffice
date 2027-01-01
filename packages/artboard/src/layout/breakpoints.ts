// SPDX-License-Identifier: Apache-2.0
// Breakpoints of websites (docs/spec/auto-layout.md, Breakpoints): desktop is the stored
// design; tablet and phone override only what changes, and cascade desktop → tablet → phone.
import type { Breakpoint, CanvasElement, LayoutOverride, Page, Responsive } from '../types'

export type Width = 'desktop' | Breakpoint

/** the preview widths and where each breakpoint starts to apply (below `below`) */
export const BREAKPOINTS = {
  desktop: { preview: 1440 },
  tablet: { preview: 768, below: 1024 },
  phone: { preview: 390, below: 640 },
} as const

/**
 * Apps (docs/spec/auto-layout.md, Apps): the design is the phone and the base; `tablet`
 * applies from 600 px up to the desktop width, where the app is a phone-wide column again.
 */
export const APP = {
  tabletFrom: 600,
  desktopFrom: 1024,
  maxWidth: 480,
  tabletContent: 720,
} as const

export type LayoutKind = 'site' | 'app'

/** the breakpoint a viewport width is in (the base is `desktop`: an app's phone design) */
export function breakpointAt(width: number, kind: LayoutKind = 'site'): Width {
  if (kind === 'app')
    return width >= APP.tabletFrom && width < APP.desktopFrom ? 'tablet' : 'desktop'
  if (width < BREAKPOINTS.phone.below) return 'phone'
  if (width < BREAKPOINTS.tablet.below) return 'tablet'
  return 'desktop'
}

/** the overrides that apply at a breakpoint, in cascade order */
function chain(r: Responsive | undefined, bp: Width): LayoutOverride[] {
  if (!r || bp === 'desktop') return []
  return bp === 'tablet' ? [r.tablet ?? {}] : [r.tablet ?? {}, r.phone ?? {}]
}

/** field by field; `padding`, `margin` and `constraints` are values, so replaced whole */
function merge<T extends object>(base: T | undefined, patch: object | undefined): T | undefined {
  if (!patch) return base
  const out: Record<string, unknown> = { ...(base ?? {}) }
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) out[k] = v
  return out as T
}

/** the effective override fields at a breakpoint (tablet, then phone over it) */
export function overrideAt(r: Responsive | undefined, bp: Width): LayoutOverride {
  let out: LayoutOverride = {}
  for (const o of chain(r, bp)) {
    out = {
      ...out,
      ...o,
      ...(o.layout || out.layout ? { layout: merge(out.layout, o.layout) } : {}),
      ...(o.autoLayout || out.autoLayout
        ? { autoLayout: merge(out.autoLayout, o.autoLayout) }
        : {}),
    }
  }
  return out
}

/**
 * The element as it is at a breakpoint: its overrides applied over the stored design.
 * `order`, `collapse` and `hidden` are read with `overrideAt`; the rest lands on the
 * element's own fields (a copy; children are not visited).
 */
export function effectiveElement<T extends CanvasElement>(el: T, bp: Width): T {
  if (bp === 'desktop' || !el.responsive) return el
  const o = overrideAt(el.responsive, bp)
  const out = { ...el } as T & Record<string, unknown>
  for (const k of ['x', 'y', 'width', 'height'] as const) if (o[k] !== undefined) out[k] = o[k]!
  if (o.hidden !== undefined) out.hidden = o.hidden
  if (o.layout) out.layout = merge(el.layout, o.layout)
  if (o.autoLayout && el.type === 'group' && el.autoLayout)
    (out as { autoLayout?: unknown }).autoLayout = merge(el.autoLayout, o.autoLayout)
  if (el.type === 'text') {
    if (o.fontSize !== undefined) (out as { fontSize: number }).fontSize = o.fontSize
    if (o.align !== undefined) (out as { align: string }).align = o.align
    if (o.lineHeight !== undefined) (out as { lineHeight: number }).lineHeight = o.lineHeight
  }
  return out
}

export function effectivePage(page: Page, bp: Width): Page {
  if (bp === 'desktop' || !page.responsive || !page.autoLayout) return page
  const o = overrideAt(page.responsive, bp)
  return o.autoLayout ? { ...page, autoLayout: merge(page.autoLayout, o.autoLayout) } : page
}

/** the minimum size of text designed at `n` px (docs/spec/responsive-web.md, Breakpoints) */
export function minFontSize(n: number): number {
  if (n <= 16) return n
  if (n <= 22) return Math.max(15, 0.9 * n)
  return Math.min(n, 12 + 0.36 * n)
}

/**
 * A text's size at a viewport width (docs/spec/auto-layout.md, Fluid display type): the
 * breakpoint's size; on desktop, display type (over 22 px) shrinks with the viewport below
 * the design width, never under its tablet size (or its minimum).
 */
export function fontSizeAt(
  el: CanvasElement,
  width: number,
  designWidth: number,
  kind: LayoutKind = 'site',
): number {
  if (el.type !== 'text') return 0
  const bp = breakpointAt(width, kind)
  if (kind === 'app') return (effectiveElement(el, bp) as typeof el).fontSize
  const own = effectiveElement(el, bp) as typeof el
  if (bp !== 'desktop' || el.fontSize <= 22 || width >= designWidth) return own.fontSize
  return Math.max(fluidFloor(el), (el.fontSize * width) / designWidth)
}

/** the smallest a desktop display size gets: its tablet size, else its minimum */
export function fluidFloor(el: CanvasElement): number {
  if (el.type !== 'text') return 0
  return Math.min(el.fontSize, el.responsive?.tablet?.fontSize ?? minFontSize(el.fontSize))
}

/** roles of running text, whose manual line breaks give way below desktop */
const RUNNING = new Set(['body', 'subtitle', 'caption', 'quote', 'footer', 'attribution'])

/** running text: its role, or no role at body size */
export const isRunning = (el: CanvasElement) =>
  el.type === 'text' && (el.role ? RUNNING.has(el.role) : el.fontSize <= 22)

/**
 * The offsets of a text's soft line breaks (docs/spec/auto-layout.md, Soft line breaks): in
 * running text (its role, or no role at body size), a break after a line of 20 or more
 * characters that does not end a sentence or a clause list (. ! ? : ; and their wide forms),
 * before a line that is not a list item nor, in a footer, starts with a capital or a digit.
 * Below desktop they are spaces.
 */
export function softBreaks(el: CanvasElement): number[] {
  if (el.type !== 'text' || !el.text.includes('\n') || !isRunning(el)) return []
  const out: number[] = []
  const lines = el.text.split('\n')
  let at = 0
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i]!
    at += line.length
    const next = lines[i + 1]!
    if (
      line.trim().length >= 20 &&
      !/[.!?:;\u3002\uff01\uff1f\uff1a\uff1b]\s*$/.test(line) &&
      next.trim() &&
      // an address and the opening hours under it are two facts, not one wrapped sentence
      !(el.role === 'footer' && /^\s*[\p{Lu}\d]/u.test(next)) &&
      !/^\s*([-\u2022*\u2013]|\d+[.)])\s/.test(next)
    )
      out.push(at)
    at += 1
  }
  return out
}

/** the text with its soft breaks as spaces (same length, so runs keep their ranges) */
export function softText(el: CanvasElement): string {
  if (el.type !== 'text') return ''
  const soft = softBreaks(el)
  if (!soft.length) return el.text
  const chars = el.text.split('')
  for (const i of soft) chars[i] = ' '
  return chars.join('')
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The element with `patch` written into breakpoint `bp`'s override, keeping only what
 * differs from what it inherits (a value equal to the inherited one is dropped, and an
 * empty override with it). Returns a new element.
 */
export function setOverride<T extends CanvasElement | Page>(
  el: T,
  bp: Breakpoint,
  patch: LayoutOverride,
): T {
  const below: Width = bp === 'tablet' ? 'desktop' : 'tablet'
  const own: LayoutOverride = { ...(el.responsive?.[bp] ?? {}), ...patch }
  if (patch.layout) own.layout = { ...(el.responsive?.[bp]?.layout ?? {}), ...patch.layout }
  if (patch.autoLayout)
    own.autoLayout = { ...(el.responsive?.[bp]?.autoLayout ?? {}), ...patch.autoLayout }
  // what it would inherit without this breakpoint's own override
  const inherited =
    'elements' in el
      ? { autoLayout: effectivePage(el as Page, below).autoLayout }
      : (() => {
          const e = effectiveElement(el as CanvasElement, below) as unknown as Record<
            string,
            unknown
          >
          return { ...e, ...overrideAt((el as CanvasElement).responsive, below) }
        })()
  const base = inherited as Record<string, unknown>
  for (const k of Object.keys(own) as (keyof LayoutOverride)[]) {
    const v = own[k]
    if (v === undefined) {
      delete own[k]
      continue
    }
    if ((k === 'layout' || k === 'autoLayout') && typeof v === 'object') {
      const from = (base[k] ?? {}) as Record<string, unknown>
      const rest = Object.fromEntries(
        Object.entries(v as Record<string, unknown>).filter(
          ([f, x]) => x !== undefined && !same(from[f], x),
        ),
      )
      if (Object.keys(rest).length) (own as Record<string, unknown>)[k] = rest
      else delete own[k]
    } else if (same(base[k], v)) delete own[k]
  }
  const responsive: Responsive = { ...(el.responsive ?? {}) }
  if (Object.keys(own).length) responsive[bp] = own
  else delete responsive[bp]
  const out = { ...el } as T
  if (Object.keys(responsive).length) out.responsive = responsive
  else delete out.responsive
  return out
}
