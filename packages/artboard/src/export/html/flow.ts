// SPDX-License-Identifier: Apache-2.0
// The CSS export of auto layout (docs/spec/auto-layout.md, CSS export): the export's own
// rendered page, its element nodes restyled as flexbox, absolute children by their
// constraints, and one media block per breakpoint with what changes there. No script but
// the menu's Esc (shells.ts).
import { webStack } from '@gladoffice/fonts/fallback'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type {
  AutoLayout,
  CanvasElement,
  ColorScheme,
  GroupElement,
  ImageElement,
  Page,
  SchemeName,
} from '../../types'
import { contrastRatio, parseColor } from '../../utils/color'
import { backdropOf, firstColour, placedElements, shownSet } from '../../utils/scheme'
import { SCHEME_KEPT, type OtherColour } from './scheme'
import { pictureLeaves } from './picture-leaves'
import { maskOutline } from '../../utils/mask'
import { isPlainColor } from '../../text/runs'
import {
  APP,
  BREAKPOINTS,
  isRunning,
  softBreaks,
  effectiveElement,
  effectivePage,
  fluidFloor,
  overrideAt,
  type Width,
} from '../../layout/breakpoints'
import {
  accordionPairs,
  contentless,
  defaultConstraints,
  hasRoom,
  heldOpen,
} from '../../layout/resolve'
import { physicalSpacing } from '../../layout/direction'
import { groundOf } from '../../components/responsive/frame'

type Decls = Record<string, string>

/** the smallest text size below 390 px (docs/spec/auto-layout.md, CSS export: Units) */
const MIN_TEXT = 12

/** the page's own rules: the frame, the menu button, empty picture frames */
export const FLOW_CSS = `
html{overflow-x:hidden}
@media (max-width:389.98px){.al-page{--fmin:${MIN_TEXT}px}}
.artboard-frame{width:100%}
img[src=""]{visibility:hidden}
.al-menu{display:none;--menu-fg:var(--menu-fg-l,#111);--menu-bg:var(--menu-bg-l,#fff);--menu-ink:var(--menu-ink-l,var(--menu-fg))}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) .al-menu{--menu-fg:var(--menu-fg-d,var(--menu-fg-l,#111));--menu-bg:var(--menu-bg-d,var(--menu-bg-l,#fff));--menu-ink:var(--menu-ink-d,var(--menu-ink-l,var(--menu-fg)))}}
:root[data-theme="dark"] .al-menu{--menu-fg:var(--menu-fg-d,var(--menu-fg-l,#111));--menu-bg:var(--menu-bg-d,var(--menu-bg-l,#fff));--menu-ink:var(--menu-ink-d,var(--menu-ink-l,var(--menu-fg)))}
.al-acc{display:none}
.al-acc details{border-bottom:1px solid currentColor;padding:14px 0}
.al-acc summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:12px}
.al-acc summary>*{flex:1 1 auto;min-width:0}
.al-acc summary::-webkit-details-marker{display:none}
.al-acc summary::after{content:'+';font-size:22px;line-height:1}
.al-acc details[open] summary::after{content:'\\2212'}
.al-acc details>:not(summary){margin-top:10px!important}
.al-cta-bar{display:none}
@media (max-width:639.98px){
:where(a.artboard-el,button.artboard-el,[data-href]){min-height:44px;display:flex!important;flex-direction:column;justify-content:center}
:is(a,button).artboard-el>.al-in{min-height:44px}
:is(a.artboard-el,button.artboard-el,.artboard-text a[href]):not(.gl-stretch,.gl-thru)::after{content:"";position:absolute;inset:min(0px,calc(50% - 22.5px));z-index:-1}
:where(a.artboard-el,button.artboard-el){position:relative}
:is(a,button).artboard-el:not(.gl-stretch,.gl-thru){isolation:isolate}
.artboard-text a[href]{position:relative}
.artboard-text:has(a[href]){isolation:isolate}
:is(.artboard-text:has(a[href]),.artboard-text:has(a[href]) *){pointer-events:none}
:is(.artboard-text a[href],.artboard-text a[href] *){pointer-events:auto}
}
@media (max-width:639.98px){
.al-cta-bar{display:block;position:sticky;bottom:0;z-index:15;padding:12px 20px calc(12px + env(safe-area-inset-bottom, 0px));background:var(--menu-bg,#fff);box-shadow:0 -8px 24px -16px rgba(0,0,0,.35);align-self:stretch;margin-top:auto}
html{scroll-padding-bottom:88px}
@supports (animation-timeline: view()){
.al-page{timeline-scope:--al-cta}
.al-cta-source{view-timeline:--al-cta block}
.al-cta-bar{animation:al-cta-in linear both;animation-timeline:--al-cta;animation-range:exit 0% exit 100%}
}
}
@keyframes al-cta-in{from{opacity:0;visibility:hidden;translate:0 100%}to{opacity:1;visibility:visible;translate:0 0}}
.al-pin::after{content:'';display:block;height:var(--pin,0px)}
.al-pinned{position:sticky!important;top:0!important}
.al-stick{position:sticky!important;top:var(--stick,0px)!important;z-index:1}
.al-menu>summary{list-style:none;cursor:pointer;width:44px;height:44px;display:flex;align-items:center;justify-content:center;border-radius:8px;position:relative;z-index:20}
.al-page [data-el-id]:has(details.al-menu[open]){z-index:40}
.al-menu>summary::-webkit-details-marker{display:none}
.al-menu>summary i,.al-menu>summary i::before,.al-menu>summary i::after{display:block;width:22px;height:2px;background:var(--menu-ink);position:relative;content:''}
.al-menu>summary i::before{position:absolute;top:-7px}
.al-menu>summary i::after{position:absolute;top:7px}
.al-menu>summary:focus-visible{outline:2px solid var(--menu-ink);outline-offset:2px}
.al-menu nav{position:absolute;top:auto;inset-inline-start:auto;inset-inline-end:0;z-index:30;box-sizing:border-box;width:max-content;min-width:min(220px,calc(100vw - 32px));max-width:calc(100vw - 32px);max-height:calc(100vh - 96px);max-height:calc(100dvh - 96px);overflow-y:auto;overscroll-behavior:contain;margin-top:4px;padding:8px 0;background:var(--menu-bg);box-shadow:0 12px 32px -12px rgba(0,0,0,.35);border-radius:10px}
.al-menu nav a{display:flex;align-items:center;box-sizing:border-box;min-height:44px;padding:10px 20px;font-size:17px;line-height:1.3;color:var(--menu-fg);text-decoration:none;overflow-wrap:anywhere;font-family:var(--menu-font,inherit)}
.al-menu nav a:focus-visible{outline:2px solid var(--menu-fg);outline-offset:-4px}
@media (max-width:1023.98px){
.al-pin::after{display:none}
.al-pinned,.al-stick{position:relative!important;top:auto!important}
.al-br{white-space:normal}
.al-page [data-el-type="text"]{overflow-wrap:break-word}.al-page [data-el-type="text"].al-run{hyphens:auto;-webkit-hyphens:auto}
}
.al-page [data-el-type="text"]:lang(ko),.al-page [data-el-type="text"]:lang(ko) [style*="word-break"]{word-break:keep-all!important;overflow-wrap:anywhere}
`
/** The system policy drops scroll-only layout even when scripts are disabled. */
export const FLOW_REDUCED_MOTION_CSS = `
@media (prefers-reduced-motion:reduce){
.al-pin::after{display:none}
.al-pinned,.al-stick{position:relative!important;top:auto!important}
}
`
const px = (n: number) => `${Math.round(n * 100) / 100}px`
/** spacing: design px times the page's spacing unit `--s` (fluid on desktop) */
const sp = (n: number) => (n ? `calc(${Math.round(n * 100) / 100} * var(--s, 1px))` : '0px')
const pct = (a: number, b: number) => `${b ? Math.round((a / b) * 1e6) / 1e4 : 0}%`
const PX = /(-?\d*\.?\d+)px\b/g

type Outline = NonNullable<ReturnType<typeof maskOutline>>
/** a picture's shape as a CSS mask: the outline stretched over whatever box it gets (the
 * canvas's `clip-path: path()` is in designed px and would not follow a resized box) */
function maskDecls(o: Outline, w: number, h: number): Decls {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path d="${o.d}"${o.fillRule ? ` fill-rule="${o.fillRule}"` : ''}/></svg>`
  const v = `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0/100% 100% no-repeat`
  return { 'clip-path': 'none', '-webkit-mask': v, mask: v }
}

/**
 * A picture cut to a shape in flow (docs/spec/auto-layout.md, CSS export): its clip as a
 * stretched mask and its border as the same outline stretched with it, per breakpoint from
 * `sizes` (desktop, tablet, phone); one size when the picture scales as one with its group.
 * Returns the rules a breakpoint changes.
 */
function maskPicture(
  n: HTMLElement,
  el: ImageElement,
  sizes: { width: number; height: number }[],
  sel: string,
): Rule[] {
  const outlines = sizes.map((z) =>
    maskOutline({ mask: el.mask, width: z.width, height: z.height }),
  )
  if (!outlines[0]) return []
  const decls = outlines.map((o, i) => maskDecls(o!, sizes[i]!.width, sizes[i]!.height))
  for (const clip of Array.from(n.querySelectorAll<HTMLElement>('[data-image-clip]')))
    for (const [k, v] of Object.entries(decls[0]!)) clip.style.setProperty(k, v)
  // shadows drawn from the outline stretch with it too
  for (const svg of Array.from(n.querySelectorAll('svg[data-shadow]')))
    svg.setAttribute('preserveAspectRatio', 'none')
  const fluid = sizes.length > 1
  for (const border of Array.from(n.querySelectorAll<SVGElement>('svg[data-image-border]'))) {
    border.setAttribute('preserveAspectRatio', 'none')
    // in a box CSS resizes the stroke keeps its designed width (a scaled group scales it)
    if (fluid) border.querySelector('path')?.setAttribute('vector-effect', 'non-scaling-stroke')
  }
  if (!fluid) return []
  const rules: Rule[] = [{ sel: `${sel} [data-image-clip]`, decls: decls as [Decls, Decls, Decls] }]
  // a breakpoint with its own outline draws its own border, shown only there
  const own = outlines.map((o, i) => i > 0 && o!.d !== outlines[i - 1]!.d)
  if (!own.some(Boolean)) return rules
  for (const border of Array.from(n.querySelectorAll<SVGElement>('svg[data-image-border]'))) {
    border.setAttribute('data-bp', '0')
    let last: SVGElement = border
    for (const [i, o] of outlines.entries()) {
      if (!own[i]) continue
      const copy = border.cloneNode(true) as SVGElement
      copy.setAttribute('data-bp', String(i))
      copy.setAttribute('viewBox', `0 0 ${sizes[i]!.width} ${sizes[i]!.height}`)
      copy.querySelector('path')?.setAttribute('d', o!.d)
      copy.style.display = 'none'
      last.after(copy)
      last = copy
    }
  }
  // each drawing is shown from its breakpoint down to the next one that has its own
  const shownFrom = own.map((_, i) => Math.max(0, own.lastIndexOf(true, i)))
  for (const k of [0, ...own.flatMap((b, i) => (b ? [i] : []))])
    rules.push({
      sel: `${sel} svg[data-image-border][data-bp="${k}"]`,
      decls: shownFrom.map((f) => ({ display: f === k ? 'block' : 'none' })) as unknown as [
        Decls,
        Decls,
        Decls,
      ],
    })
  return rules
}

/** the flex container of an auto layout */
function containerDecls(al: AutoLayout): Decls {
  const a = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' }
  const j = {
    start: 'flex-start',
    center: 'center',
    end: 'flex-end',
    'space-between': 'space-between',
  }
  return {
    display: 'flex',
    'flex-direction': al.direction,
    'column-gap': sp(al.direction === 'row' ? al.gap : (al.lineGap ?? al.gap)),
    'row-gap': sp(al.direction === 'column' ? al.gap : (al.lineGap ?? al.gap)),
    padding: `${sp(al.padding.t)} ${sp(al.padding.r)} ${sp(al.padding.b)} ${sp(al.padding.l)}`,
    'flex-wrap': al.wrap && !al.swipe && al.direction === 'row' ? 'wrap' : 'nowrap',
    'align-items': a[al.align],
    'justify-content': j[al.justify],
    // a swipe row scrolls sideways and snaps (docs/spec/auto-layout.md, Mobile patterns)
    ...(al.swipe && al.direction === 'row'
      ? { 'overflow-x': 'auto', 'scroll-snap-type': 'x mandatory', 'scrollbar-width': 'none' }
      : { 'overflow-x': 'visible', 'scroll-snap-type': 'none' }),
  }
}

/** an element in its parent: auto layout (`parent` given) or placed by constraints */
function childDecls(
  el: CanvasElement,
  hidden: boolean,
  order: number | undefined,
  parent: AutoLayout | null,
  design: { w: number; h: number },
  bp: Width,
  room: boolean,
): Decls {
  if (hidden) return { display: 'none' }
  const l = el.layout ?? {}
  const d: Decls = { display: 'block' }
  if (parent && !l.absolute && l.pin !== 'stay') {
    const row = parent.direction === 'row'
    const w = l.width ?? 'fixed'
    const h = l.height ?? (el.type === 'text' ? 'hug' : 'fixed')
    d.position = 'relative'
    d.left = 'auto'
    d.top = 'auto'
    d.flex = 'none'
    d['align-self'] = 'auto'
    if (w === 'fill') {
      if (row) {
        d.flex = `${l.grow ?? 1} 1 0px`
        d['min-width'] = '0px'
        d.width = 'auto'
      } else {
        d['align-self'] = 'stretch'
        d.width = 'auto'
      }
    } else if (w === 'fixed') {
      d.width = px(el.width)
      // in a column, never wider than the parent's line less its own side margins: a fixed box
      // set in from the edge shrinks below the design width instead of overflowing
      const inset = Math.max(0, l.margin?.l ?? 0) + Math.max(0, l.margin?.r ?? 0)
      d['max-width'] = inset && !row ? `calc(100% - ${sp(inset)})` : '100%'
      // a text in a row too narrow for it gives way down to its longest word
      if (row && el.type === 'text')
        Object.assign(d, { flex: '0 1 auto', 'min-width': 'min-content' })
    } else d.width = 'auto'
    // text paints over the art it was set on (an overlap kept as a negative margin)
    if (el.type === 'text') d['z-index'] = '1'
    if (h === 'ratio') {
      d['aspect-ratio'] = l.ratio ? String(l.ratio) : `${el.width} / ${el.height}`
      d.height = 'auto'
      // the ratio alone sets the height: a stretched box would otherwise grow to its
      // content's automatic minimum (a square drawing's view box)
      d['min-height'] = '0px'
    } else if (h === 'fixed') d.height = px(el.height)
    else if (h === 'fill') {
      if (row) d['align-self'] = 'stretch'
      else {
        // before it grows: as the engine's fillBasis
        const { minHeight } = l
        const own = minHeight !== undefined ? sp(minHeight) : room ? '0px' : px(el.height)
        d.flex = `${l.grow ?? 1} 0 ${heldOpen(el, bp) ? 'auto' : own}`
      }
      d.height = 'auto'
    } else d.height = 'auto'
    if (l.minWidth !== undefined) d['min-width'] = px(l.minWidth)
    if (l.maxWidth !== undefined) d['max-width'] = `min(100%, ${px(l.maxWidth)})`
    // a designed minimum height shrinks with the desktop range's spacing (no empty bands)
    if (l.minHeight !== undefined) d['min-height'] = sp(l.minHeight)
    const m = l.margin
    d.margin = m ? `${sp(m.t)} ${sp(m.r)} ${sp(m.b)} ${sp(m.l)}` : '0px'
    if (order !== undefined) d.order = String(order)
    // an app's bars stay at the viewport's edge, clear of the device's own (safe areas)
    if (l.pin === 'top')
      Object.assign(d, {
        position: 'sticky',
        top: '0px',
        'z-index': '10',
        'padding-top': 'env(safe-area-inset-top, 0px)',
      })
    // (the top margin in the shorthand: a longhand beside a shorthand holding var() empties it)
    if (l.pin === 'bottom')
      Object.assign(d, {
        position: 'sticky',
        bottom: '0px',
        margin: m ? `auto ${sp(m.r)} ${sp(m.b)} ${sp(m.l)}` : 'auto 0px 0px 0px',
        'z-index': '10',
        'padding-bottom': 'env(safe-area-inset-bottom, 0px)',
      })
    return d
  }
  // by constraints, from the stored offsets in the parent's design box
  const c = l.constraints ?? defaultConstraints(el, design)
  // a floating child (`pin: 'stay'`) keeps its place on the screen
  d.position = l.pin === 'stay' ? 'fixed' : 'absolute'
  if (l.pin === 'stay') d['z-index'] = '30'
  d.margin = '0px'
  const axis = (mode: string, off: number, size: number, dd: number, [lo, hi, len]: string[]) => {
    const out: Decls = { [lo!]: 'auto', [hi!]: 'auto', [len!]: px(size) }
    if (mode === 'right' || mode === 'bottom') out[hi!] = px(dd - off - size)
    else if (mode === 'left-right' || mode === 'top-bottom') {
      out[lo!] = px(off)
      out[hi!] = px(dd - off - size)
      out[len!] = 'auto'
    } else if (mode === 'center') out[lo!] = `calc(50% + ${px(off - dd / 2)})`
    else if (mode === 'scale') {
      out[lo!] = pct(off, dd)
      out[len!] = pct(size, dd)
    } else out[lo!] = px(off)
    return out
  }
  Object.assign(d, axis(c.h, el.x, el.width, design.w, ['left', 'right', 'width']))
  Object.assign(d, axis(c.v, el.y, el.height, design.h, ['top', 'bottom', 'height']))
  return d
}

/**
 * Wraps the soft line breaks of a text node (character offsets into `text`) in
 * `span.al-br`, which keeps the break on desktop and is a space below it (`white-space`).
 */
function markSoftBreaks(n: HTMLElement, text: string, soft: number[]) {
  const want = new Set(soft)
  // the rendered text holds the same characters in order; count the newlines as we go
  let at = -1
  const walker = n.ownerDocument.createTreeWalker(n, 4)
  const hits: [Text, number][] = []
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
    for (let i = 0; i < t.data.length; i++) {
      if (t.data[i] !== '\n') continue
      at = text.indexOf('\n', at + 1)
      if (at >= 0 && want.has(at)) hits.push([t, i])
    }
  }
  for (const [t, i] of hits.reverse()) {
    const after = t.splitText(i)
    after.data = after.data.slice(1)
    const span = n.ownerDocument.createElement('span')
    span.className = 'al-br'
    span.textContent = '\n'
    t.parentNode!.insertBefore(span, after)
  }
}

/** a copy of an element node for a second place: no id, in the flow, as wide as it can be */
function strip(n: HTMLElement): HTMLElement {
  for (const e of [n, ...Array.from(n.querySelectorAll<HTMLElement>('[data-el-id],[id]'))]) {
    e.removeAttribute('data-el-id')
    e.removeAttribute('id')
  }
  n.style.position = 'relative'
  n.style.left = 'auto'
  n.style.top = 'auto'
  n.style.margin = '0'
  n.style.width = 'auto'
  n.style.maxWidth = '100%'
  return n
}

/**
 * An element's attribute selector. Ids are document content: every character but a letter,
 * a digit, `-` or `_` is a CSS escape, so no id can end the string or the `<style>` block.
 */
export const elSel = (id: string): string =>
  `[data-el-id="${id.replace(/[^A-Za-z0-9_-]/gu, (c) => `\\${c.codePointAt(0)!.toString(16)} `)}"]`

const style = (d: Decls) =>
  Object.entries(d)
    .map(([k, v]) => `${k}:${v}`)
    .join(';')

/** linkCss's focus ring, inside the element */
const RING_INSIDE: Decls = {
  content: "''",
  position: 'absolute',
  inset: '0px',
  'z-index': '5',
  outline: '2px solid #000',
  'outline-offset': '-4px',
  'box-shadow': 'inset 0 0 0 6px #fff',
  'pointer-events': 'none',
}

function diff(a: Decls, b: Decls): Decls {
  const out: Decls = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
    if (a[k] !== b[k]) out[k] = b[k] ?? 'unset'
  return out
}

interface Rule {
  sel: string
  decls: [Decls, Decls, Decls]
}

/** the scroll motion's structure in the page: pins and sticking elements (flow-scroll.ts) */
interface FlowMotion {
  /** pinned sections: their scroll length, `d` px plus `dv` viewports */
  pins?: { id: string; d: number; dv: number }[]
  /** sticking elements and the window (page px of the viewport's top) they stick over */
  sticks?: { id: string; from: number }[]
}

interface FlowOptions {
  motion?: FlowMotion
  rtl?: boolean
  /** an app screen (docs/spec/auto-layout.md, Apps): pinned bars, its own breakpoints */
  app?: boolean
  /** the menu button's label in the document's language */
  menu?: string
  /** both colour schemes: the colours and each colour as the other set draws it */
  scheme?: { colours: ColorScheme; other: OtherColour }
}

/** a menu's links need this contrast with its panel (WCAG AA, body text) */
const MENU_CONTRAST = 4.5

/** the ink of black and white that reads better on `bg` */
const inkOn = (bg: string) =>
  contrastRatio('#111111', bg) >= contrastRatio('#ffffff', bg) ? '#111111' : '#ffffff'

/**
 * A collapsed nav's menu colours in each scheme (docs/spec/auto-layout.md, Nav): the panel is
 * the ground the nav's links are drawn on (the shape under its first link, else the page's
 * colour), the links keep their colour; a pair under 4.5:1 takes the scheme's text on its
 * ground instead, else black or white on the panel. `ink` is the menu button's: the links'
 * own colour, on the bar.
 */
function menuColours(
  page: Page,
  linkId: string | undefined,
  scheme?: { colours: ColorScheme; other: OtherColour },
): Record<SchemeName, { fg: string; bg: string; ink: string }> {
  const placed = placedElements(page.elements)
  const at = placed.findIndex((p) => p.el.id === linkId)
  const link = at >= 0 ? placed[at]!.el : undefined
  const fg =
    link?.type === 'text' && isPlainColor(link.color) && parseColor(link.color)
      ? link.color
      : '#111111'
  const solid = (c: string) => !!c && isPlainColor(c) && (parseColor(c)?.a ?? 0) > 0.01
  const under = at >= 0 ? backdropOf(placed, at) : null
  const fill = under?.type === 'shape' ? firstColour(under.fill) : ''
  const pageBg = solid(page.background as string) ? (page.background as string) : '#ffffff'
  const [bg, bgId] = solid(fill) ? [fill, under!.id] : [pageBg, null]
  const shown = scheme ? shownSet(scheme.colours) : 'light'
  const pair = (set: SchemeName) => {
    const same = set === shown || !scheme
    const f = same ? fg : scheme!.other(linkId ?? null, true, fg)
    const b = same ? bg : scheme!.other(bgId, false, bg)
    if (contrastRatio(f, b) >= MENU_CONTRAST) return { fg: f, bg: b, ink: f }
    const own = scheme?.colours[set]
    if (own && contrastRatio(own.text, own.ground) >= MENU_CONTRAST)
      return { fg: own.text, bg: own.ground, ink: f }
    return { fg: inkOn(b), bg: b, ink: f }
  }
  return { light: pair('light'), dark: pair('dark') }
}

const walkGroups = (els: CanvasElement[], fn: (g: GroupElement) => void) => {
  for (const e of els)
    if (e.type === 'group') {
      fn(e)
      walkGroups(e.children, fn)
    }
}

/** some text shows in these elements */
const hasText = (els: CanvasElement[]): boolean =>
  els.some(
    (e) =>
      !e.hidden &&
      ((e.type === 'text' && !!e.text.trim()) || (e.type === 'group' && hasText(e.children))),
  )

/** a row in this frame (itself included) turns into a column at `bp` */
function stacks(f: GroupElement, bp: Width): boolean {
  let out = false
  walkGroups([f], (g) => {
    if (
      g.autoLayout?.direction === 'row' &&
      effectiveElement(g, bp).autoLayout?.direction === 'column'
    )
      out = true
  })
  return out
}

/**
 * A website page with auto layout as flow markup and its breakpoint CSS. `markup` is the
 * page as rendered by `renderPageMarkup` (stored desktop geometry, nested as the model).
 */
export function flowMarkup(
  page: Page,
  designWidth: number,
  markup: string,
  opts: FlowOptions = {},
): { markup: string; css: string } {
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(markup)
  const doc = tpl.content.ownerDocument
  const root = tpl.content.querySelector<HTMLElement>('[data-artboard-page]')
  if (!root || !page.autoLayout) return { markup, css: '' }
  // paddings and margins are start and end (docs/spec/auto-layout.md): written below as
  // physical sides, so on a right-to-left page `l` becomes the right
  if (opts.rtl) page = physicalSpacing(page)
  const nodes = new Map<string, HTMLElement>()
  for (const n of Array.from(root.querySelectorAll<HTMLElement>('[data-el-id]')))
    if (!nodes.has(n.getAttribute('data-el-id')!)) nodes.set(n.getAttribute('data-el-id')!, n)
  const BPS: Width[] = ['desktop', 'tablet', 'phone']
  const rules: Rule[] = []
  const inner = (n: HTMLElement) =>
    Array.from(n.children).find(
      (c) =>
        c.tagName === 'DIV' &&
        !c.hasAttribute('data-reflection') &&
        !c.hasAttribute('data-el-id') &&
        !c.hasAttribute('data-motion-part'),
    ) as HTMLElement | undefined
  let menus = 0
  /** each element's group */
  const parentOf = new Map<string, GroupElement>()
  const parents = (els: CanvasElement[], up?: GroupElement) => {
    for (const e of els) {
      if (up) parentOf.set(e.id, up)
      if (e.type === 'group') parents(e.children, e)
    }
  }
  parents(page.elements)

  // the page: the root container
  const pages = BPS.map((bp) => effectivePage(page, bp))
  root.className = `${root.className} al-page`.trim()
  const rootDecls = pages.map((p, i) => ({
    ...containerDecls(p.autoLayout!),
    position: 'relative',
    width: '100%',
    height: 'auto',
    overflow: 'clip',
    '--s': i || opts.app ? '1px' : `clamp(0.7px, calc(100vw / ${designWidth}), 1px)`,
    // an app is a screen at least as tall as the viewport, a phone-wide column on a desktop
    ...(opts.app
      ? { 'min-height': '100dvh', 'max-width': i ? 'none' : `${APP.maxWidth}px`, margin: '0 auto' }
      : {}),
  })) as unknown as [Decls, Decls, Decls]
  const bg = root.style.background
  root.setAttribute('style', style(rootDecls[0]!) + (bg ? `;background:${bg}` : ''))
  // the menu's and the call-to-action bar's ground: the page's colour, else white
  const solid =
    isPlainColor(page.background) && !/^transparent$|^rgba\(.*,\s*0\)$/i.test(page.background)
  root.style.setProperty('--menu-bg', solid ? (page.background as string) : '#ffffff')
  if (opts.rtl) root.setAttribute('dir', 'rtl')
  rules.push({ sel: '.al-page', decls: rootDecls })

  // wider than designed (owner, 2026-11-02): a section's ground spans the window while its
  // content keeps the design width, centred. The frame that holds the content (a page-level
  // section, or the first full-width frame inside it with side padding) widens its padded
  // sides by half of what the window adds to the design width; a side designed with no padding
  // stays at the window's edge and the child set against that edge grows towards it by as
  // much (its ground with it) while its own content moves in by as much. Absolute children
  // placed from a widened side move with the content. Every amount is max(0, …) of the box's
  // own width, so at and below the design width nothing moves.
  const D = designWidth
  /** half of what a frame `100%` wide adds to the design width */
  const half = `max(0px, calc(50% - ${D / 2}px))`
  const plus = (v: string, by: string) => `calc(${v} + ${by})`
  /** frame id → its widened sides; child id → the edge it grows towards and by how much */
  const centred = new Map<string, { l: boolean; r: boolean }>()
  const grows = new Map<string, { edge: 'l' | 'r'; other: number }>()
  /** child id → the side its margin grows on (a narrower child of a frame with no side padding) */
  const moves = new Map<string, 'l' | 'r'>()
  const centre = (g: CanvasElement, w: number) => {
    if (g.type !== 'group' || !g.autoLayout || g.hidden) return
    if ((g.layout?.width ?? 'fixed') !== 'fill' && g.width < w - 1) return
    const { l, r } = g.autoLayout.padding
    const flow = g.children.filter(
      (c) => !c.hidden && !c.layout?.absolute && c.layout?.pin !== 'stay',
    )
    if (l > 0 && r > 0) centred.set(g.id, { l: true, r: true })
    else if (l > 0 || r > 0) {
      // one side open to the edge: only a column whose children all touch that edge
      const edge: 'l' | 'r' = l > 0 ? 'r' : 'l'
      const touches = (c: CanvasElement) => (edge === 'l' ? c.x <= 1 : c.x + c.width >= g.width - 1)
      if (g.autoLayout.direction !== 'column' || !flow.length || !flow.every(touches)) return
      centred.set(g.id, { l: l > 0, r: r > 0 })
      for (const c of flow) grows.set(c.id, { edge, other: l + r })
    } else
      for (const c of flow) {
        // no side padding: a full-width child is a band (its own content is centred inside it);
        // a narrower one placed from the start or the end of a column moves in with the rest
        if ((c.layout?.width ?? 'fixed') === 'fill' || c.width >= g.width - 1) centre(c, g.width)
        else if (
          g.autoLayout.direction === 'column' &&
          (g.autoLayout.align === 'start' || g.autoLayout.align === 'end')
        )
          moves.set(c.id, (g.autoLayout.align === 'start') !== !!opts.rtl ? 'l' : 'r')
      }
  }
  for (const el of page.elements) centre(el, D)

  /**
   * A phone swipe row's way to the screen edges (docs/spec/auto-layout.md, Mobile patterns):
   * on each side the side paddings and margins of its ancestors at phone, the page's included.
   * Only where every ancestor flows in a column and fills its line (null otherwise).
   */
  const bleed = (row: GroupElement): { l: number; r: number } | null => {
    const wide = BREAKPOINTS.phone.below
    let l = 0
    let r = 0
    for (let x: CanvasElement = row; ;) {
      const up = parentOf.get(x.id)
      const al = up
        ? ((effectiveElement(up, 'phone') as GroupElement).autoLayout ?? up.autoLayout)
        : pages[2]!.autoLayout
      const e = effectiveElement(x, 'phone')
      const lay = e.layout ?? {}
      if (!al || al.direction !== 'column' || lay.absolute || lay.pin === 'stay') return null
      if (x !== row) {
        const w = lay.width ?? 'fixed'
        if (
          !(w === 'fill' || (w === 'fixed' && e.width >= wide)) ||
          (lay.maxWidth !== undefined && lay.maxWidth < wide)
        )
          return null
        l += lay.margin?.l ?? 0
        r += lay.margin?.r ?? 0
      }
      l += al.padding.l
      r += al.padding.r
      if (!up) return { l, r }
      x = up
    }
  }
  /** how far a grown child's content moves in: its width beyond its design width */
  const grownBy = (el: CanvasElement) => {
    const gr = grows.get(el.id)!
    return (el.layout?.width ?? 'fixed') === 'fill'
      ? `max(0px, calc(100% + ${sp(gr.other)} - ${D}px))`
      : `max(0px, calc(100% - ${px(el.width)}))`
  }

  /**
   * A page section's picture ground under the section's text: on a phone the stacked text
   * covered nearly all of it (QA scan 3, E6). There the picture is a band at the top in its
   * design proportions (between half and three quarters of its width high), the text starts
   * under it, and under the text the same picture with the same crop stays the ground (a
   * `::before` of the section's box; grounds behind the picture are hidden).
   */
  const bandOnPhone = (el: ImageElement, n: HTMLElement): Rule[] => {
    const sec = parentOf.get(el.id)
    const src = n.querySelector('img')?.getAttribute('src')
    const phoneHidden = (c: CanvasElement) => overrideAt(c.responsive, 'phone').hidden ?? !!c.hidden
    const covers = (c: CanvasElement) =>
      !!sec &&
      !!c.layout?.absolute &&
      c.x <= 1 &&
      c.y <= 1 &&
      c.x + c.width >= sec.width - 1 &&
      c.y + c.height >= sec.height - 1
    if (
      opts.app ||
      !sec ||
      !sec.autoLayout ||
      !page.elements.includes(sec) ||
      !src ||
      !covers(el) ||
      phoneHidden(el)
    )
      return []
    if (
      !effectiveElement(el, 'phone').layout?.absolute ||
      el.mask ||
      el.stretch ||
      el.recolor ||
      el.flipH ||
      el.flipV
    )
      return []
    if ((el.radius !== 0 && el.radius !== undefined) || (el.opacity ?? 1) < 0.95) return []
    // a section that holds the site's menu keeps it at the top: no band above it
    const menu = (els: CanvasElement[]): boolean =>
      els.some(
        (c) =>
          c.role === 'nav' ||
          !!overrideAt(c.responsive, 'phone').collapse ||
          (c.type === 'group' && menu(c.children)),
      )
    if (sec.role === 'nav' || menu(sec.children)) return []
    const at = sec.children.indexOf(el)
    if (!sec.children.some((c) => c !== el && !c.layout?.absolute && !phoneHidden(c))) return []
    const r = Math.min(0.75, Math.max(0.5, el.height / el.width))
    const W = Math.round(el.width)
    const box = `${elSel(sec.id)}>.al-in`
    const pt = effectiveElement(sec, 'phone').autoLayout?.padding.t ?? sec.autoLayout.padding.t
    const phone = (d: Decls): [Decls, Decls, Decls] => [{}, {}, d]
    const filter = n.style.filter
    return [
      {
        sel: elSel(el.id),
        decls: phone({
          bottom: 'auto',
          height: 'auto',
          'aspect-ratio': `${W} / ${Math.round(W * r)}`,
        }),
      },
      {
        sel: box,
        decls: phone({ 'padding-top': `calc(${sp(pt)} + ${Math.round(r * 1e6) / 1e4}%)` }),
      },
      {
        sel: `${box}::before`,
        decls: phone({
          content: '""',
          position: 'absolute',
          inset: '0',
          background: `url("${src.replace(/"/g, '%22')}") ${(el.cropX ?? 0.5) * 100}% ${(el.cropY ?? 0.5) * 100}% / cover no-repeat`,
          ...(filter && filter !== 'none' ? { filter } : {}),
        }),
      },
      ...sec.children
        .slice(0, at)
        .filter((c) => covers(c) && (c.type === 'shape' || c.type === 'image'))
        .map((c) => ({ sel: elSel(c.id), decls: phone({ visibility: 'hidden' }) })),
    ]
  }

  // a text kept for its picture, where the picture leaves it (picture-leaves.ts)
  const placed = opts.scheme ? placedElements(page.elements) : []

  const visit = (
    els: CanvasElement[],
    parent: (bp: Width) => AutoLayout | null,
    design: { w: number; h: number },
    scaled: boolean,
    wideBox?: { l: boolean; r: boolean; by: string },
  ) => {
    // a reorder at a breakpoint: every sibling gets its place there (its index by default),
    // as the engine sorts them; CSS would put an unordered sibling first
    const ordered = BPS.map(
      (bp) => bp !== 'desktop' && els.some((e) => overrideAt(e.responsive, bp).order !== undefined),
    )
    // shifted so the least is 0: the browser paints an absolute child (a ground, the page's
    // texture) as order 0, so a negative order would paint the section under it
    const least = BPS.map((bp, i) =>
      ordered[i] ? Math.min(0, ...els.map((e, k) => overrideAt(e.responsive, bp).order ?? k)) : 0,
    )
    // Tab and a screen reader follow the order shown
    if (ordered.some(Boolean)) {
      const box = parentOf.get(els[0]!.id)
      rules.push({
        sel: box ? `${elSel(box.id)}>.al-in` : '.al-page',
        decls: ordered.map((on) => (on ? { 'reading-flow': 'flex-visual' } : {})) as [
          Decls,
          Decls,
          Decls,
        ],
      })
    }
    for (const [index, el] of els.entries()) {
      const n = nodes.get(el.id)
      if (!n) continue
      const sel = elSel(el.id)
      const eff = BPS.map((bp) => effectiveElement(el, bp))
      const kept = {
        transform: n.style.transform,
        opacity: n.style.opacity,
        filter: n.style.filter,
      }
      // design chrome (a drawn status bar) is never exported: the device draws its own
      if (el.chrome) {
        n.setAttribute('style', 'display:none')
        continue
      }
      if (!scaled) {
        const decls = BPS.map((bp, i) => {
          const o = overrideAt(el.responsive, bp)
          const hidden = bp === 'desktop' ? !!el.hidden : (o.hidden ?? !!el.hidden)
          const order = bp === 'desktop' ? undefined : (o.order ?? (ordered[i] ? index : undefined))
          const d = childDecls(
            bp,
            up ? hasRoom(effectiveElement(up, bp) as GroupElement) : !!opts.app,
            eff[i]!,
            hidden,
            order === undefined ? undefined : order - least[i]!,
            parent(bp),
            design,
          )
          // an auto-layout group's box is a column its container fills, so a min-height on the
          // group reaches the container and the absolute children (a ground) placed in it
          if (!hidden && el.type === 'group' && el.autoLayout)
            Object.assign(d, { display: 'flex', 'flex-direction': 'column' })
          // placed from a widened side of a frame whose content is centred when wide: from that box
          if (i === 0 && wideBox && d.position === 'absolute') {
            const full = d.left === '0px' && d.right === '0px'
            if (!full)
              for (const [k, side] of [
                ['left', 'l'],
                ['right', 'r'],
              ] as const)
                if (wideBox[side] && d[k]?.endsWith('px')) d[k] = plus(d[k]!, wideBox.by)
          }
          // a narrower child of a frame with no side padding moves in with the centred content
          // (in the margin shorthand: a longhand beside a shorthand holding var() would empty it)
          const mv = moves.get(el.id)
          if (i === 0 && mv && d.position === 'relative') {
            const m = eff[i]!.layout?.margin ?? { t: 0, r: 0, b: 0, l: 0 }
            const side = (n: number, k: 'l' | 'r') => (k === mv ? plus(sp(n), half) : sp(n))
            d.margin = `${sp(m.t)} ${side(m.r, 'r')} ${sp(m.b)} ${side(m.l, 'l')}`
          }
          // a child set against a side open to the edge grows towards it (wide windows): by half
          // of what its frame's content box adds beyond the design width less the other padding
          const gr = grows.get(el.id)
          if (i === 0 && gr && d.position === 'relative' && d.width?.endsWith('px'))
            d.width = plus(d.width, `max(0px, calc(100% + ${sp(gr.other)} - ${D}px))`)
          // a hug group with no content in flow keeps its design proportions (a rule: its
          // height), its min-height a floor, as the engine (docs/spec/auto-layout.md, Sizing)
          const e = eff[i]!
          if (
            !hidden &&
            !o.collapse &&
            d.position === 'relative' &&
            d.height === 'auto' &&
            e.type === 'group' &&
            (e.layout?.height ?? 'fixed') === 'hug'
          ) {
            const kind = contentless(e, bp)
            if (kind === 'ratio') d['aspect-ratio'] = `${e.width} / ${e.height}`
            else if (kind === 'rule') d.height = px(e.height)
          }
          return d
        }) as [Decls, Decls, Decls]
        n.setAttribute('style', style(decls[0]))
        for (const [k, v] of Object.entries(kept)) if (v) n.style.setProperty(k, v)
        rules.push({ sel, decls })
      }
      // pictures cover whatever box they get, panned as their crop
      if (el.type === 'image' && !scaled) {
        for (const img of Array.from(n.querySelectorAll<HTMLElement>('img'))) {
          img.style.cssText += `;position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;object-position:${(el.cropX ?? 0.5) * 100}% ${(el.cropY ?? 0.5) * 100}%;transform:${el.flipH || el.flipV ? `scale(${el.flipH ? -1 : 1}, ${el.flipV ? -1 : 1})` : 'none'}`
        }
        rules.push(...maskPicture(n, el, eff, sel))
        rules.push(...bandOnPhone(el, n))
      }
      // text: sizes in units of the breakpoint's size; desktop display type is fluid
      if (el.type === 'text' && !scaled) {
        const size = el.fontSize || 16
        // below 390 px no text reads under 12 px (`--fmin`, FLOW_CSS): a size that is, at
        // some breakpoint, under 12 px gets the floor
        const least = Math.min(
          1,
          ...eff.slice(1).map((e) => (e.type === 'text' ? e.fontSize / size : 1)),
        )
        for (const t of [
          n,
          ...Array.from(n.querySelectorAll<HTMLElement>('[style*="font-size"]')),
        ]) {
          const fs = t.style.fontSize
          if (!fs.endsWith('px')) continue
          const v = `calc(${parseFloat(fs)} * var(--fu, 1px))`
          t.style.fontSize = parseFloat(fs) * least < MIN_TEXT ? `max(var(--fmin, 0px), ${v})` : v
        }
        const fu = eff.map((e, i) => {
          if (i === 0)
            return size > 22 && !opts.app
              ? {
                  '--fu': `clamp(${Math.round((fluidFloor(el) / size) * 1e4) / 1e4}px, calc(100vw / ${designWidth}), 1px)`,
                }
              : { '--fu': '1px' }
          const k = e.type === 'text' ? e.fontSize / size : 1
          // rounded up: a designed breakpoint size never reads a fraction under it (11.9994 px)
          return { '--fu': `${Math.ceil(k * 1e4 - 1e-6) / 1e4}px` }
        }) as unknown as [Decls, Decls, Decls]
        n.style.setProperty('--fu', fu[0]['--fu']!)
        rules.push({ sel, decls: fu })
        // the designer's line breaks inside running text give way below desktop
        // running text may hyphenate below desktop (the page's `lang` picks the rules)
        if (isRunning(el)) n.classList.add('al-run')
        const soft = softBreaks(el)
        if (soft.length) markSoftBreaks(n, el.text, soft)
        const al = eff.map((e) => (e.type === 'text' ? e.align : 'left'))
        rules.push({
          sel: `${sel} [style*="text-align"]`,
          decls: al.map((a, i) => (i && a !== el.align ? { 'text-align': a } : {})) as [
            Decls,
            Decls,
            Decls,
          ],
        })
        const left = opts.scheme && pictureLeaves(placed, el, page, opts.scheme)
        if (left && left.color)
          rules.push({
            sel: `${sel},${sel} *`,
            decls: left.leaves.map((l) => (l ? { color: left.color! } : {})) as [
              Decls,
              Decls,
              Decls,
            ],
          })
        const lh = eff.map((e) => (e.type === 'text' ? e.lineHeight : 0))
        rules.push({
          sel: `${sel} [style*="line-height"]`,
          decls: lh.map((v, i) =>
            i && v !== el.lineHeight ? { 'line-height': String(v) } : {},
          ) as [Decls, Decls, Decls],
        })
      }
      if (el.type !== 'group') continue
      const box = inner(n)
      if (el.scaleContent && !scaled) {
        // the content scales as one picture: every length inside in units of its width
        n.style.setProperty('container-type', 'inline-size')
        n.style.setProperty('--u', `calc(100cqw / ${el.width})`)
        // pictures cut to a shape inside scale with the group, their outline as designed
        const pictures = (els: CanvasElement[]): ImageElement[] =>
          els.flatMap((c) =>
            c.type === 'image' ? [c] : c.type === 'group' ? pictures(c.children) : [],
          )
        for (const p of pictures((el as GroupElement).children)) {
          const pn = n.querySelector<HTMLElement>(elSel(p.id))
          if (pn) maskPicture(pn, p, [p], '')
        }
        // drawings in px (lines, connectors) scale with their box: a viewBox of their size
        for (const svg of Array.from(n.querySelectorAll('svg:not([viewBox])'))) {
          const w = parseFloat(svg.getAttribute('width') ?? '')
          const h = parseFloat(svg.getAttribute('height') ?? '')
          if (!(w > 0 && h > 0)) continue
          svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
          svg.setAttribute('width', '100%')
          svg.setAttribute('height', '100%')
        }
        for (const s of Array.from(n.querySelectorAll<HTMLElement>('[style]')))
          s.setAttribute(
            'style',
            s.getAttribute('style')!.replace(PX, (_, v) => `calc(${v} * var(--u))`),
          )
        continue
      }
      if (scaled) continue
      const g = el as GroupElement
      if (box && g.autoLayout) {
        // the chrome's band is left out of the padding above the content: the device's own bar
        // (its safe area) takes that place
        const band = Math.max(0, ...g.children.filter((c) => c.chrome).map((c) => c.y + c.height))
        // a section whose room at the bottom came from its minimum height keeps some of it once
        // its content grows past the minimum (a wide window): as much as its top padding, at
        // most the room it was designed with, so its last line never meets the next section
        const roomBelow = (() => {
          const l = g.layout
          if ((l?.height ?? 'fixed') !== 'hug' || !l?.minHeight || g.autoLayout!.padding.b > 0)
            return 0
          const flow = g.children.filter(
            (c) => !c.hidden && !c.layout?.absolute && c.layout?.pin !== 'stay',
          )
          if (!flow.length) return 0
          const spare = g.height - Math.max(...flow.map((c) => c.y + c.height))
          return spare > 1 ? Math.min(spare, Math.max(g.autoLayout!.padding.t, 24)) : 0
        })()
        const al0 = (i: number) => {
          let a = (eff[i] as GroupElement).autoLayout ?? g.autoLayout!
          if (i === 0 && roomBelow) a = { ...a, padding: { ...a.padding, b: roomBelow } }
          return band ? { ...a, padding: { ...a.padding, t: Math.max(0, a.padding.t - band) } } : a
        }
        const cd = BPS.map((_, i) => ({
          ...containerDecls(al0(i)),
          ...(i === 0 && (centred.has(g.id) || grows.has(g.id))
            ? (() => {
                const p = al0(0).padding
                const c = centred.get(g.id)
                const gr = grows.get(g.id)
                const side = (n: number, k: 'l' | 'r') =>
                  c?.[k] ? plus(sp(n), half) : gr?.edge === k ? plus(sp(n), grownBy(g)) : sp(n)
                return { padding: `${sp(p.t)} ${side(p.r, 'r')} ${sp(p.b)} ${side(p.l, 'l')}` }
              })()
            : {}),
          position: 'relative',
          width: '100%',
          height: 'auto',
          flex: '1 0 auto',
          'box-sizing': 'border-box',
        })) as unknown as [Decls, Decls, Decls]
        box.setAttribute('style', style(cd[0]))
        box.classList.add('al-in')
        rules.push({ sel: `${sel}>.al-in`, decls: cd })
        // a group drawn as a menu button where it collapses (docs/spec/auto-layout.md, Nav)
        const collapse = BPS.map(
          (bp) => bp !== 'desktop' && !!overrideAt(el.responsive, bp).collapse,
        )
        if (collapse.some(Boolean)) {
          const links = Array.from(box.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(
            (a) => !a.closest('.al-menu'),
          )
          if (links.length) {
            const firstText = (
              els: CanvasElement[],
            ): Extract<CanvasElement, { type: 'text' }> | undefined => {
              for (const c of els) {
                if (c.type === 'text') return c
                const t = c.type === 'group' ? firstText(c.children) : undefined
                if (t) return t
              }
            }
            const first = firstText(g.children)
            const d = doc.createElement('details')
            d.className = 'al-menu'
            // both schemes' colours written here: the scheme export leaves them
            d.setAttribute('data-scheme-owner', SCHEME_KEPT)
            const colours = menuColours(page, first?.id, opts.scheme)
            for (const [set, k] of [
              ['light', 'l'],
              ['dark', 'd'],
            ] as const) {
              if (set === 'dark' && !opts.scheme) break
              const c = colours[set]
              d.style.setProperty(`--menu-fg-${k}`, c.fg)
              d.style.setProperty(`--menu-bg-${k}`, c.bg)
              d.style.setProperty(`--menu-ink-${k}`, c.ink)
            }
            if (first?.fontFamily) d.style.setProperty('--menu-font', webStack(first.fontFamily))
            const s = doc.createElement('summary')
            s.setAttribute('aria-label', opts.menu ?? 'Menu')
            s.appendChild(doc.createElement('i'))
            const nav = doc.createElement('nav')
            for (const a of links) {
              // a link on a button's shape: the button's label
              const label =
                (a.textContent ?? '').trim() ||
                (a.parentElement?.closest('.al-in')?.textContent ?? '').trim()
              if (!label) continue
              const b = nav.appendChild(doc.createElement('a'))
              for (const name of ['href', 'target', 'rel'])
                if (a.hasAttribute(name)) b.setAttribute(name, a.getAttribute(name)!)
              b.textContent = label
            }
            d.append(s, nav)
            n.appendChild(d)
            menus++
            rules.push({
              sel: `${sel}>.al-in`,
              decls: collapse.map((c) => (c ? { display: 'none' } : {})) as [Decls, Decls, Decls],
            })
            rules.push({
              sel: `${sel}>.al-menu`,
              decls: collapse.map((c) => (c ? { display: 'block' } : {})) as [Decls, Decls, Decls],
            })
            rules.push({
              sel,
              decls: collapse.map((c) =>
                c
                  ? {
                      display: 'flex',
                      'justify-content': 'flex-end',
                      'align-items': 'center',
                      overflow: 'visible',
                      'min-height': '44px',
                    }
                  : {},
              ) as [Decls, Decls, Decls],
            })
            // the panel hangs from the nav's inline-end edge: the boxes between the button and
            // the first group across the bar are not positioned there (none of them holds an
            // absolute child), so that group's box is the panel's containing block
            BPS.forEach((bp, i) => {
              if (!collapse[i]) return
              const flat = (x: CanvasElement) => {
                const e = effectiveElement(x, bp)
                return !e.layout?.absolute && e.layout?.pin !== 'stay'
              }
              // filling a row beside siblings is not across the bar
              const spans = (x: CanvasElement) => {
                const e = effectiveElement(x, bp)
                const w = e.layout?.width ?? 'fixed'
                const up = parentOf.get(x.id)
                const row =
                  up &&
                  ((effectiveElement(up, bp) as GroupElement).autoLayout ?? up.autoLayout)
                    ?.direction === 'row'
                const alone =
                  !up ||
                  up.children.filter(
                    (c) =>
                      c.id !== x.id && flat(c) && !c.hidden && !overrideAt(c.responsive, bp).hidden,
                  ).length === 0
                return (
                  (w === 'fill' && (!row || alone)) ||
                  (w === 'fixed' && e.width >= (bp === 'phone' ? 360 : 720))
                )
              }
              const holdsAbsolute = (x: GroupElement) =>
                x.children.some((c) => !c.hidden && !flat(c))
              const at = (decls: Decls) =>
                BPS.map((_, j) => (j === i ? decls : {})) as [Decls, Decls, Decls]
              const chain: string[] = []
              if (flat(g)) {
                chain.push(sel)
                for (
                  let up = parentOf.get(g.id);
                  up && flat(up) && !spans(up) && !holdsAbsolute(up) && parentOf.has(up.id);
                  up = parentOf.get(up.id)
                )
                  chain.push(elSel(up.id), `${elSel(up.id)}>.al-in`)
              }
              for (const c of chain) rules.push({ sel: c, decls: at({ position: 'static' }) })
            })
          }
        }
        // the row cuts what leaves it: a card's focus ring goes inside, over what the card draws
        if (swipe.some(Boolean))
          rules.push(
            {
              sel: `${sel}>.al-in>:focus-visible`,
              decls: swipe.map((on) => (on ? { outline: 'none', 'box-shadow': 'none' } : {})) as [
                Decls,
                Decls,
                Decls,
              ],
            },
            {
              sel: `${sel}>.al-in>:focus-visible::after`,
              decls: swipe.map((on) => (on ? RING_INSIDE : {})) as [Decls, Decls, Decls],
            },
          )
        visit(
          g.children,
          (bp) => (effectiveElement(g, bp) as GroupElement).autoLayout ?? g.autoLayout!,
          { w: g.width, h: g.height },
          false,
          centred.has(g.id)
            ? { ...centred.get(g.id)!, by: half }
            : grows.has(g.id)
              ? {
                  l: grows.get(g.id)!.edge === 'l',
                  r: grows.get(g.id)!.edge === 'r',
                  by: grownBy(g),
                }
              : undefined,
        )
        // a swipe row's children: a share of the row each, snapping
        const swipe = BPS.map(
          (_, i) => !!((eff[i] as GroupElement).autoLayout ?? g.autoLayout)?.swipe,
        )
        if (swipe.some(Boolean))
          rules.push({
            sel: `${sel}>.al-in>[data-el-id]`,
            decls: swipe.map((on) =>
              on
                ? { flex: '0 0 min(80%, 320px)', 'scroll-snap-align': 'start', 'max-width': 'none' }
                : {},
            ) as [Decls, Decls, Decls],
          })
        // on phone it runs to the screen edges, the first card still on the content edge
        const edges = swipe[2] ? bleed(g) : null
        if (edges) {
          const m = eff[2]!.layout?.margin ?? { t: 0, r: 0, b: 0, l: 0 }
          const p = al0(2).padding
          const l = edges.l + m.l + p.l
          const r = edges.r + m.r + p.r
          const phone = (d: Decls) => [{}, {}, d] as [Decls, Decls, Decls]
          rules.push({
            sel,
            decls: phone({
              'align-self': 'stretch',
              width: 'auto',
              'max-width': 'none',
              margin: `${sp(m.t)} ${px(-edges.r)} ${sp(m.b)} ${px(-edges.l)}`,
            }),
          })
          rules.push({
            sel: `${sel}>.al-in`,
            decls: phone({
              padding: `${sp(p.t)} ${px(r)} ${sp(p.b)} ${px(l)}`,
              'scroll-padding-left': px(l),
              'scroll-padding-right': px(r),
            }),
          })
        }
        // an accordion: each heading and what follows it as <details>, the stack hidden there
        const acc = BPS.map((bp) => bp !== 'desktop' && !!overrideAt(el.responsive, bp).accordion)
        const pairs = acc.some(Boolean) ? accordionPairs(g.children) : []
        if (pairs.length) {
          const list = doc.createElement('div')
          list.className = 'al-acc'
          // a card's ground colours its question (its text was set on it)
          const groundOf = (head: CanvasElement): string | undefined => {
            const card = g.children.find(
              (c) => c.type === 'group' && JSON.stringify(c).includes(`"id":"${head.id}"`),
            ) as GroupElement | undefined
            const find = (els: CanvasElement[]): string | undefined => {
              for (const c of els) {
                if (
                  c.layout?.absolute &&
                  c.type === 'shape' &&
                  isPlainColor(c.fill) &&
                  c.fill !== 'transparent'
                )
                  return c.fill
                const f = c.type === 'group' ? find(c.children) : undefined
                if (f) return f
              }
            }
            return card ? find(card.children) : undefined
          }
          for (const p of pairs) {
            const d = doc.createElement('details')
            const ground = groundOf(p.head)
            if (ground)
              d.setAttribute(
                'style',
                `background:${ground};border:0;border-radius:12px;padding:14px 16px;margin-bottom:10px`,
              )
            const sm = doc.createElement('summary')
            const head = nodes.get(p.head.id)?.cloneNode(true) as HTMLElement | undefined
            if (head) sm.appendChild(strip(head))
            d.appendChild(sm)
            for (const b of p.body) {
              const c = nodes.get(b.id)?.cloneNode(true) as HTMLElement | undefined
              if (c) d.appendChild(strip(c))
            }
            list.appendChild(d)
          }
          n.appendChild(list)
          rules.push({
            sel: `${sel}>.al-in`,
            decls: acc.map((a) => (a ? { display: 'none' } : {})) as [Decls, Decls, Decls],
          })
          rules.push({
            sel: `${sel}>.al-acc`,
            decls: acc.map((a) => (a ? { display: 'block' } : {})) as [Decls, Decls, Decls],
          })
        }
      } else if (box) {
        // an absolute group: its children by their constraints
        box.style.height = '100%'
        visit(g.children, () => null, { w: g.width, h: g.height }, false)
      }
    }
  }
  visit(
    page.elements,
    (bp) => pages[BPS.indexOf(bp)]!.autoLayout!,
    { w: designWidth, h: page.height ?? 0 },
    false,
  )

  // the page's call to action again in a bar at the bottom of a phone (Mobile patterns)
  const cta = pages[2]!.responsive?.phone?.ctaBar ?? page.responsive?.phone?.ctaBar
  const source = cta ? nodes.get(cta) : undefined
  if (source) {
    const bar = doc.createElement('div')
    bar.className = 'al-cta-bar'
    bar.appendChild(strip(source.cloneNode(true) as HTMLElement))
    root.appendChild(bar)
    // the bar shows once the page's own call to action has scrolled away (CSS view timeline)
    source.classList.add('al-cta-source')
  }

  // scroll motion's structure (docs/spec/auto-layout.md, Scroll motion): each top-level
  // section says where it was designed; a pinned section sticks in a wrapper as tall as its
  // scroll; a sticking element is sticky from where it was designed to stick
  for (const el of page.elements)
    nodes.get(el.id)?.setAttribute('data-al-y', String(Math.round(el.y)))
  const abs = new Map<string, number>()
  const walk = (els: CanvasElement[], dy: number) => {
    for (const e of els) {
      abs.set(e.id, e.y + dy)
      if (e.type === 'group') walk(e.children, e.y + dy)
    }
  }
  walk(page.elements, 0)
  ;(opts.motion?.pins ?? []).forEach((p, j) => {
    const n = nodes.get(p.id)
    if (!n || !n.parentElement) return
    const wrap = doc.createElement('div')
    wrap.className = 'al-pin'
    wrap.setAttribute('data-pin', String(j))
    wrap.setAttribute('data-al-y', String(Math.round(abs.get(p.id) ?? 0)))
    // the scroll length is content after the section (a sticky element moves only within its
    // container's content box, never into its padding)
    wrap.setAttribute(
      'style',
      `align-self:stretch;flex:none;--pin:calc(${Math.round(p.d)}px + ${Math.round(p.dv * 100)}vh)`,
    )
    n.parentElement.insertBefore(wrap, n)
    wrap.appendChild(n)
    n.classList.add('al-pinned')
  })
  for (const st of opts.motion?.sticks ?? []) {
    const n = nodes.get(st.id)
    if (!n) continue
    n.classList.add('al-stick')
    n.style.setProperty('--stick', `${Math.max(0, Math.round((abs.get(st.id) ?? 0) - st.from))}px`)
  }

  // a panel follows its column (QA scan 3 and 4, E10): a shape in a solid colour placed
  // behind some of a frame's (or the page's) columns that is hidden, or (narrower than its
  // frame) whose row stacks, at a breakpoint leaves the texts drawn on it on another ground
  // there. From that breakpoint the columns (and loose texts) drawn wholly on it each draw its
  // colour (a ground of their own, in its colours in either scheme) and the panel is left out.
  // A frame with a ground of its own is on that ground: the search stops there. The nearest
  // panel claims a column first (a deeper frame's panel paints over a shallower one's).
  if (!opts.app) {
    const frames: GroupElement[] = [
      {
        id: '',
        width: designWidth,
        autoLayout: page.autoLayout,
        children: page.elements,
      } as unknown as GroupElement,
    ]
    walkGroups(page.elements, (g) => {
      if (g.autoLayout) frames.push(g)
    })
    const claimed = new Set<string>()
    // what each element is drawn on (the panel itself, or something nearer: a card's ground)
    const all = placedElements(page.elements)
    const at = new Map(all.map((q, i) => [q.el, i]))
    const drawnOn = (c: CanvasElement) => backdropOf(all, at.get(c)!)
    for (const f of frames.reverse()) {
      for (const d of f.children) {
        if (d.type !== 'shape' || !d.layout?.absolute || d.hidden) continue
        if (
          !isPlainColor(d.fill) ||
          /^transparent$/i.test(d.fill) ||
          (d.fillImage && !d.fillImage.texture)
        )
          continue
        const breaks = BPS.map((bp, i) => {
          if (!i) return false
          if (overrideAt(d.responsive, bp).hidden) return true
          return d.width < f.width - 2 && stacks(f, bp)
        })
        if (!breaks.some(Boolean)) continue
        // across within the panel, and most of its height on it (a column may start a little
        // above the panel's top)
        const inside = (x: number, y: number, c: CanvasElement) =>
          x >= d.x - 4 &&
          x + c.width <= d.x + d.width + 4 &&
          Math.min(y + c.height, d.y + d.height) - Math.max(y, d.y) >= 0.6 * c.height
        /** every text in flow among `els` is drawn on the panel */
        const allOn = (els: CanvasElement[]): boolean =>
          els.every(
            (c) =>
              c.layout?.absolute ||
              c.hidden ||
              (c.type === 'text'
                ? !c.text.trim() || drawnOn(c) === d
                : c.type !== 'group' || allOn(c.children)),
          )
        const held: CanvasElement[] = []
        const find = (els: CanvasElement[], ox: number, oy: number) => {
          for (const c of els) {
            if (c.layout?.absolute || c.hidden || claimed.has(c.id)) continue
            if (
              c.type === 'text' &&
              c.text.trim() &&
              inside(ox + c.x, oy + c.y, c) &&
              drawnOn(c) === d
            )
              held.push(c)
            if (c.type !== 'group' || !c.autoLayout || groundOf(c)) continue
            const x = ox + c.x
            const y = oy + c.y
            if (inside(x, y, c) && hasText(c.children) && allOn(c.children)) held.push(c)
            else find(c.children, x, y)
          }
        }
        find(f.children, 0, 0)
        if (!held.length) continue
        for (const c of held) {
          const n = nodes.get(c.id)
          if (!n) continue
          claimed.add(c.id)
          const g = doc.createElement('div')
          g.setAttribute('data-gl-col', '')
          // its colours are the panel's in either scheme (schemeMarkup)
          g.setAttribute('data-scheme-owner', d.id)
          // under a text's letters: behind its content, in the text's own layer (z-index 1)
          const under = c.type === 'text' ? ';z-index:-1' : ''
          g.setAttribute(
            'style',
            `display:none;position:absolute;inset:0;pointer-events:none;background-color:${d.fill}${under}`,
          )
          n.insertBefore(g, n.firstChild)
          rules.push({
            sel: `${elSel(c.id)}>[data-gl-col]`,
            decls: breaks.map((b) => (b ? { display: 'block' } : {})) as [Decls, Decls, Decls],
          })
        }
        rules.push({
          sel: elSel(d.id),
          decls: breaks.map((b) => (b ? { display: 'none' } : {})) as [Decls, Decls, Decls],
        })
      }
    }
  }

  // the breakpoints: what each changes from the width above it
  const media = opts.app
    ? [`@media (min-width:${APP.tabletFrom}px) and (max-width:${APP.desktopFrom - 0.02}px){`, '']
    : [
        `@media (max-width:${BREAKPOINTS.tablet.below - 0.02}px){`,
        `@media (max-width:${BREAKPOINTS.phone.below - 0.02}px){`,
      ]
  // rules that only add (menus, accordions, swipe rows) have no desktop set to diff against:
  // each breakpoint's own declarations, scoped to its own range, so a phone that turns one
  // off again is not left with the tablet's
  const tabletOnly = `@media (min-width:${BREAKPOINTS.phone.below}px) and (max-width:${BREAKPOINTS.tablet.below - 0.02}px){`
  /** breakpoint `i`'s rules: full sets as changes from the width above, additive ones whole */
  const lines = (i: 1 | 2, which: 'full' | 'additive' | 'all'): string[] =>
    rules.flatMap((r) => {
      const additive = !Object.keys(r.decls[0]).length
      if ((which === 'full' && additive) || (which === 'additive' && !additive)) return []
      const body = additive ? r.decls[i] : diff(r.decls[i - 1]!, r.decls[i])
      const decl = Object.entries(body)
        .map(([k, v]) => `${k}:${v}!important`)
        .join(';')
      return decl ? [`${r.sel}{${decl}}`] : []
    })
  const wrap = (head: string, ls: string[]) => (ls.length ? `${head}\n${ls.join('\n')}\n}` : '')
  const blocks = opts.app
    ? [wrap(media[0]!, lines(1, 'all'))]
    : [
        wrap(media[0]!, lines(1, 'full')),
        wrap(tabletOnly, lines(1, 'additive')),
        wrap(media[1]!, lines(2, 'all')),
      ]
  void menus
  // around an app on a desktop window: a quiet backdrop
  const around = opts.app
    ? `\n@media (min-width:${APP.desktopFrom}px){body{background:#eceef3}}`
    : ''
  return { markup: tpl.innerHTML, css: blocks.filter(Boolean).join('\n') + around }
}
