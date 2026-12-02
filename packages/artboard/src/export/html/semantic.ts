// SPDX-License-Identifier: Apache-2.0
// Semantic boxes and links in the web export (docs/spec/editors.md, Website & App design,
// Semantic boxes and links). The editor keeps a layout frame, its ground shape and its texts;
// the export of a page laid out by CSS writes them as the web writes buttons and cards: plain
// shapes and straight lines are CSS on a `div`, a frame draws its own ground, a button is one
// `<a>` whose hover effects listen on it, and every link has a hover of its own or its kind's.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type {
  AutoLayout,
  CanvasElement,
  GradientFill,
  GroupElement,
  LayoutOverride,
  MotionPolicy,
  Page,
  ShapeElement,
} from '../../types'
import type { Step, Timeline } from '../../animation/timeline'
import { groundOf } from '../../components/responsive/frame'
import { roundedRectRadius } from '../../data/adjust'
import { overrideAt } from '../../layout/breakpoints'
import { isGradient } from '../../utils/fills'
import { strokeDash } from '../../utils/outline'
import { isPlainShadow } from '../../utils/shadow'
import { shaderLook } from '../../animation/shader-still'

type Decls = Record<string, string>

/** what a visitor can follow: an anchor, or a link around links (motion.md, 9.21) */
const LINK = 'a[href],[data-href]'
/** what a visitor can press: a link, or a button with no link yet */
const ACTIVE = `${LINK},button`

const r2 = (n: number) => Math.round(n * 100) / 100
const pct = (n: number) => `${Math.round(n * 1e6) / 1e4}%`
const isNone = (c: unknown) => typeof c !== 'string' || /^(transparent|none)$/i.test(c)

/**
 * The corner radius CSS draws a shape's outline with ('' for square corners), or null. A
 * rounded rectangle's corners are round: 12 % of its shorter side (owner, 2026-11-02), or what
 * its handle sets (`roundedRectRadius`).
 */
function plainRadius(s: ShapeElement): string | null {
  // a path that is the box's own ellipse draws what a circle does
  if (s.path) return FULL_ELLIPSE.test(s.path.trim()) && !s.adjust ? '50%' : null
  // round corners in px whatever the box's proportions (its handle moved or not)
  if (s.shapeId === 'rounded-rect') return `${r2(roundedRectRadius(s.width, s.height, s))}px`
  if (s.adjust) return null
  // a semicircle is the box's upper half-ellipse, its flat side at the bottom (shapes.ts)
  if (s.shapeId === 'semicircle')
    return s.flipV ? '0 0 50% 50% / 0 0 100% 100%' : '50% 50% 0 0 / 100% 100% 0 0'
  return ({ rect: '', pill: '9999px', circle: '50%' } as Record<string, string>)[s.shapeId] ?? null
}

/** two half arcs from the top middle to the bottom middle and back: the box's ellipse */
const SEP = String.raw`\s*[ ,]\s*`
const FULL_ELLIPSE = new RegExp(
  String.raw`^M\s*50${SEP}0\s*A\s*50${SEP}50${SEP}0${SEP}1${SEP}([01])${SEP}50${SEP}100\s*A\s*50${SEP}50${SEP}0${SEP}1${SEP}\1${SEP}50${SEP}0\s*Z$`,
  'i',
)

/**
 * A gradient as CSS over a `w` × `h` box, as the canvas draws it: the SVG gradient is set in
 * the box's unit square and stretched with it, so its direction and length change with the
 * box's proportions; a radial one is an ellipse reaching the box's edges.
 */
export function gradientCss(f: GradientFill, w: number, h: number): string {
  // the canvas rounds the offsets to whole percents (gradientSvgStops)
  const stops = f.stops
    .slice()
    .sort((a, b) => a.offset - b.offset)
    .map((s) => ({ c: s.color, t: Math.round(s.offset * 100) / 100 }))
  if (f.type === 'radial')
    return `radial-gradient(50% 50% at 50% 50%, ${stops.map((s) => `${s.c} ${r2(s.t * 100)}%`).join(', ')})`
  const rad = ((f.angle - 90) * Math.PI) / 180
  const gx = Math.cos(rad) / Math.max(1, w)
  const gy = Math.sin(rad) / Math.max(1, h)
  const th = Math.atan2(gx, -gy)
  const k = (Math.abs(w * Math.sin(th)) + Math.abs(h * Math.cos(th))) * Math.hypot(gx, gy) || 1
  return `linear-gradient(${r2((th * 180) / Math.PI)}deg, ${stops
    .map((s) => `${s.c} ${r2((0.5 + (s.t - 0.5) / k) * 100)}%`)
    .join(', ')})`
}

/**
 * The CSS that draws a plain shape as the canvas does (fill, corners, border as a ring centred
 * on the outline, a plain drop shadow), or null when CSS cannot draw it as well. `tiles`: a
 * tiled texture is allowed (its tiles stay a layer of their own). `alpha`: the shape's opacity
 * written into its colours (a frame's ground, whose frame keeps its own opacity).
 */
function plainLook(s: ShapeElement, tiles = false, alpha = 1): Decls | null {
  const radius = plainRadius(s)
  if (radius === null) return null
  if (s.fillPattern || s.fillSketch || s.bevel) return null
  // how a stroke is drawn matters only when there is one
  if (s.strokeWidth > 0 && (s.strokeKind || s.strokeCompound || s.strokeGradient)) return null
  if (s.strokeWidth > 0 && strokeDash(s)) return null
  if (s.shadow && !isPlainShadow(s.shadow)) return null
  if (shaderLook(s)) return null
  if (
    s.fillImage &&
    !(tiles && s.fillImage.mode === 'tile' && s.fillImage.tile && !(s.strokeWidth > 0))
  )
    return null
  if (alpha < 1 && (isGradient(s.fill) || s.shadow || s.fillImage)) return null
  const tint = (c: string) =>
    alpha < 1 ? `color-mix(in srgb, ${c} ${r2(alpha * 100)}%, transparent)` : c
  const d: Decls = {}
  if (radius) d['border-radius'] = radius
  if (!s.fillImage) {
    if (isGradient(s.fill)) d['background-image'] = gradientCss(s.fill, s.width, s.height)
    else if (!isNone(s.fill)) d['background-color'] = tint(s.fill)
  }
  const shadows: string[] = []
  if (s.strokeWidth > 0 && !isNone(s.stroke ?? '#000')) {
    // the canvas strokes the outline's middle: half inside, half outside
    const half = `${r2(s.strokeWidth / 2)}px`
    const c = tint(s.stroke ?? '#000')
    shadows.push(`inset 0 0 0 ${half} ${c}`, `0 0 0 ${half} ${c}`)
  }
  if (s.shadow) shadows.push(`${s.shadow.x}px ${s.shadow.y}px ${s.shadow.blur}px ${s.shadow.color}`)
  if (shadows.length) d['box-shadow'] = shadows.join(', ')
  return d
}

const css = (d: Decls) =>
  Object.entries(d)
    .map(([k, v]) => `${k}:${v}`)
    .join(';')

/** the hover kinds: text links, links on a run of text, buttons, pictures and cards */
type Kind = 'ht' | 'hr' | 'hb' | 'hc'

/**
 * The hover rules of the kinds `k` names (a selector per kind). Moving: a picture or a card
 * lifts 3 px and the button tint fades in over 160 ms; still: nothing moves (a card
 * brightens instead) and every change is at once.
 */
const hoverRules = (k: (kind: Kind) => string, still: boolean) => `
${k('ht')}:is(:hover,:focus-visible) [style*="text-decoration"]{text-decoration-line:underline!important;text-decoration-thickness:.07em!important;text-underline-offset:.2em!important}
${k('hr')}:is(:hover,:focus-visible),${k('hr')}:is(:hover,:focus-visible) *{text-decoration-line:underline!important;text-decoration-thickness:.07em!important;text-underline-offset:.2em!important}
${k('hb')}::before{content:"";position:absolute;inset:0;border-radius:inherit;background:oklch(from var(--gl-ink,currentColor) clamp(0, calc((0.56 - l) * 1000), 1) 0 h);opacity:0;transition:${still ? 'none' : 'opacity .16s'};pointer-events:none}
${k('hb')}:is(:hover,:focus-visible)::before{opacity:.12}
${
  still
    ? `${k('hc')}{transition:none}${k('hc')}:is(:hover,:focus-visible,:has(.gl-stretch:focus-visible)){translate:none;filter:brightness(1.08)}`
    : `${k('hc')}{transition:translate .2s cubic-bezier(.2,.7,.3,1)}${k('hc')}:is(:hover,:focus-visible,:has(.gl-stretch:focus-visible)){translate:0 -3px}`
}
`
/** a link with no hover of its own: `gl-<kind>` */
const plain = (kind: Kind) => `.gl-${kind}`
/** both: a link with no hover of its own, and one whose own hover does not play (`gl-o<kind>`) */
const both = (kind: Kind) => `:is(.gl-${kind},.gl-o${kind})`

/**
 * The default hovers (`gl-ht` text links, `gl-hr` links on a run of text, `gl-hb` buttons,
 * `gl-hc` pictures and cards) and a collapsed menu's links, under the document's motion
 * policy (docs/spec/motion.md, 1.5 and 9.27). A button's fill moves away from its label's
 * lightness to white or black (a light label darkens it, a dark or mid-tone one, OKLCH
 * lightness under 0.56, lightens it), so its contrast only grows,
 * in both schemes. A link with a hover of its own also carries its kind's still default
 * (`gl-o<kind>`), shown where its own hover does not play: always under `never`, under
 * reduced motion under `system` and `hover-only` (whose hovers move as designed otherwise),
 * never under `always`. Without motion
 * hovers stay: nothing moves, a card brightens instead of lifting, changes are at once.
 */
export function linkCss(policy?: MotionPolicy): string {
  const rules =
    policy === 'never'
      ? hoverRules(both, true)
      : policy === 'always'
        ? hoverRules(plain, false)
        : `${hoverRules(plain, false)}@media (prefers-reduced-motion:reduce){${hoverRules(both, true)}}`
  return `${rules}button.gl-btn{appearance:none;border:0;margin:0;padding:0;background:none;font:inherit;color:inherit;text-align:inherit;cursor:pointer}
[data-gl-card]{position:relative!important;isolation:isolate}
:is(.gl-stretch,.gl-thru,.gl-thru>.al-in,[data-gl-card]>.al-in){position:static!important}
.gl-stretch::after{content:"";position:absolute;inset:0;z-index:5}
.gl-above{position:relative!important;z-index:6!important}
.gl-pass,.gl-pass>.al-in{pointer-events:none}.gl-pass>:not(.al-in,.gl-pass),.gl-pass>.al-in>:not(.gl-pass){pointer-events:auto}
.al-menu nav a:is(:hover,:focus-visible){text-decoration:underline;text-underline-offset:.2em}
`
}

interface Semantic {
  markup: string
  /** the page with its buttons' labels centred (flowMarkup lays it out) */
  page: Page
  /** a ground's id → its frame's: the ground's effects play on the frame */
  moved: Map<string, string>
  /** an element's id → the link its hover effects listen on */
  listen: Map<string, string>
  /** a stretched link's or a frame's id (between it and its card) → the card its press plays on */
  press: Map<string, string>
  /** `step|member`: a press step its member's link does not play (retargetTimeline) */
  apart: Set<string>
}

const walk = (els: CanvasElement[], fn: (el: CanvasElement) => void) => {
  for (const el of els) {
    fn(el)
    if (el.type === 'group') walk(el.children, fn)
  }
}

const allSteps = (t: Timeline): Step[] => [
  ...t.auto,
  ...t.clicks.flat(),
  ...(t.camera ?? []),
  ...(t.loops ?? []),
  ...(t.hover ?? []),
  ...(t.scroll ?? []),
  ...(t.scrub ?? []),
]

/** a node again with another tag: its attributes and children kept */
export function retag(n: HTMLElement, tag: string): HTMLElement {
  const out = n.ownerDocument.createElement(tag)
  for (const a of Array.from(n.attributes)) out.setAttribute(a.name, a.value)
  while (n.firstChild) out.appendChild(n.firstChild)
  n.replaceWith(out)
  return out
}

const LINK_ATTRS = ['href', 'target', 'rel']

/** turns `to` into the link `from` was; `from` stays as a plain element */
function moveLink(from: HTMLElement, to: HTMLElement): HTMLElement {
  const a = to.tagName === 'A' ? to : retag(to, 'a')
  for (const k of LINK_ATTRS) {
    const v = from.getAttribute(k)
    if (v !== null) a.setAttribute(k, v)
  }
  return a
}

/** a frame that turns into a menu or an accordion at a breakpoint */
const reshaped = (f: CanvasElement) =>
  (['tablet', 'phone'] as const).some((bp) => {
    const o = overrideAt(f.responsive, bp)
    return !!o.collapse || !!o.accordion
  })

/**
 * The rendered page (`renderPageMarkup`) of a page laid out by CSS made semantic, before the
 * flow restyling: plain shapes and lines as CSS, frames drawing their plain grounds
 * (`data-ground`, painted by `paintGrounds` once the colour schemes are written), buttons as
 * one link, the default hover classes. `timeline` is the page's (bounded) timeline.
 */
export function semanticMarkup(page: Page, markup: string, timeline: Timeline): Semantic {
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(markup)
  const root = tpl.content
  const nodes = new Map<string, HTMLElement>()
  for (const n of Array.from(root.querySelectorAll<HTMLElement>('[data-el-id]'))) {
    const id = n.getAttribute('data-el-id')!
    if (!nodes.has(id)) nodes.set(id, n)
  }
  const byId = new Map<string, CanvasElement>()
  walk(page.elements, (el) => byId.set(el.id, el))
  const steps = allSteps(timeline)
  /** a step moves the element's drawing (a stroke drawn on, an outline morphing, a shader) */
  const drawingMoves = (id: string) =>
    steps.some(
      (s) => s.id === id && (!!s.gl || (s.parts ?? []).some((p) => p.part !== 'hover-fill')),
    )
  const isLink = (n: Element) => n.matches(LINK)
  /** what a hover effect plays on or listens on: a frame with one is drawn to be pointed at */
  const pointed = new Set((timeline.hover ?? []).flatMap((s) => [s.id, ...(s.on ?? [])]))
  /**
   * A frame drawn as a box: its ground (`groundOf`, or drawn on it), a plain shape behind its
   * flow inset a little (a button with a margin round its plate), or its one child framed so
   */
  const grounded = (f: GroupElement): boolean => {
    if (nodes.get(f.id)?.hasAttribute('data-ground') || groundOf(f)) return true
    const firstFlow = f.children.findIndex((c) => !c.layout?.absolute)
    const inset = (firstFlow < 0 ? f.children : f.children.slice(0, firstFlow)).some(
      (c) =>
        c.type === 'shape' &&
        !c.hidden &&
        c.width * c.height >= 0.8 * f.width * f.height &&
        c.x <= 8 &&
        c.y <= 8 &&
        f.width - c.x - c.width <= 8 &&
        f.height - c.y - c.height <= 8,
    )
    const only = f.children.length === 1 ? f.children[0]! : null
    return (
      inset || (only?.type === 'group' && !!only.autoLayout && !reshaped(only) && grounded(only))
    )
  }
  const moved = new Map<string, string>()
  const listen = new Map<string, string>()
  const press = new Map<string, string>()

  // a frame draws its plain ground
  walk(page.elements, (f) => {
    if (f.type !== 'group' || !f.autoLayout || reshaped(f)) return
    const g = groundOf(f)
    const fn = nodes.get(f.id)
    const gn = g && nodes.get(g.id)
    if (!g || g.type !== 'shape' || !fn || !gn || g.responsive || g.rotation) return
    if (!plainLook(g, false, g.opacity ?? 1) || drawingMoves(g.id)) return
    if (gn.querySelector('[data-reflection],[data-motion-part]:not([data-for])')) return
    const others = Array.from(fn.querySelectorAll(LINK)).filter((x) => x !== gn)
    // a link on the ground is the frame's, when nothing else in the frame links elsewhere (a
    // label linking to the same place makes the frame the link below)
    const same = others.every(
      (x) => x.tagName === 'A' && x.getAttribute('href') === gn.getAttribute('href'),
    )
    if (isLink(gn) && (isLink(fn) || fn.parentElement?.closest(LINK) || !same)) return
    // the hover fill it drew for its label: inside the frame, under the content
    const parts = Array.from(gn.querySelectorAll<HTMLElement>('[data-for]'))
    for (const p of parts.reverse()) {
      // in the frame's own corners
      p.style.borderRadius = 'inherit'
      // its colours stay the ground's in the other scheme (schemeMarkup)
      p.setAttribute('data-scheme-owner', g.id)
      fn.insertBefore(p, fn.firstChild)
    }
    let frame = fn
    if (isLink(gn) && !others.length) frame = moveLink(gn, fn)
    gn.remove()
    nodes.delete(g.id)
    nodes.set(f.id, frame)
    frame.setAttribute('data-ground', g.id)
    moved.set(g.id, f.id)
  })

  // a section's ground picture that fades with the scroll fades to the colour designed behind
  // it, the page's, in either scheme (docs/spec/motion.md, 2.4); a frame drawing its own
  // ground already has one
  const fades = (id: string) =>
    [...(timeline.scroll ?? []), ...(timeline.scrub ?? [])].some(
      (s) => s.id === id && (s.kf ?? []).some((f) => f.opacity !== undefined && f.opacity < 1),
    )
  const behind =
    typeof page.background === 'string' && !isNone(page.background) ? page.background : null
  if (behind)
    walk(page.elements, (f) => {
      if (f.type !== 'group' || !f.autoLayout) return
      const fn = nodes.get(f.id)
      if (!fn || fn.hasAttribute('data-ground')) return
      // the frame's covering children behind its flow (its ground, a scrim over it): a fading
      // picture among them with no shape painted behind it
      const near = (a: number, b: number) => Math.abs(a - b) <= 1
      const covers = (c: CanvasElement) =>
        !c.hidden &&
        !!c.layout?.absolute &&
        near(c.x, 0) &&
        near(c.y, 0) &&
        near(c.width, f.width) &&
        near(c.height, f.height)
      const firstFlow = f.children.findIndex((c) => !c.layout?.absolute)
      const back = (firstFlow < 0 ? f.children : f.children.slice(0, firstFlow)).filter(covers)
      const at = back.findIndex((c) => c.type === 'image' && fades(c.id))
      if (at >= 0 && !back.slice(0, at).some((c) => c.type === 'shape'))
        fn.setAttribute('data-fade-ground', behind)
    })

  // a button is one link: a frame with a ground whose only text is its one link's
  const buttons = new Set<string>()
  walk(page.elements, (f) => {
    if (f.type !== 'group' || !f.autoLayout || reshaped(f)) return
    const fn = nodes.get(f.id)
    if (!fn || isLink(fn) || fn.parentElement?.closest(LINK)) return
    if (!grounded(f)) return
    // a button's or a small card's size, never a section's
    if (f.height > 160) return
    // its links all go to one place (a label and its ground may both link)
    const links = Array.from(fn.querySelectorAll<HTMLElement>(LINK))
    if (!links.length || links.some((x) => x.tagName !== 'A' || x.hasAttribute('data-run'))) return
    if (new Set(links.map((x) => x.getAttribute('href'))).size !== 1) return
    const l = links[0]!
    const inside = new Set(
      links
        .flatMap((x) => [x, ...Array.from(x.querySelectorAll('[data-el-id]'))])
        .map((n) => n.getAttribute('data-el-id')),
    )
    const texts: string[] = []
    walk((f as GroupElement).children, (c) => {
      const shown =
        !c.hidden ||
        overrideAt(c.responsive, 'tablet').hidden === false ||
        overrideAt(c.responsive, 'phone').hidden === false
      if (c.type === 'text' && shown && c.text.trim()) texts.push(c.id)
    })
    if (!texts.length || texts.some((t) => !inside.has(t))) return
    const a = moveLink(l, fn)
    nodes.set(f.id, a)
    for (const x of links) {
      const label = retag(x, 'div')
      for (const k of [...LINK_ATTRS, 'data-link-page', 'data-link-url']) label.removeAttribute(k)
      nodes.set(label.getAttribute('data-el-id')!, label)
    }
    a.setAttribute('data-gl-ink', texts[0]!)
    buttons.add(f.id)
  })

  // a button with no link yet is a <button>: a frame drawn as a button (a ground, at most
  // 160 px tall) whose one flow child is a short call-to-action label; focusable, with the
  // button hover, for the site's owner to wire up
  walk(page.elements, (f) => {
    if (f.type !== 'group' || !f.autoLayout || reshaped(f) || f.height > 160) return
    const fn = nodes.get(f.id)
    if (!fn || fn.tagName !== 'DIV' || fn.closest(ACTIVE) || fn.querySelector(ACTIVE)) return
    if (!fn.hasAttribute('data-ground') && !groundOf(f)) return
    const flow = f.children.filter((c) => !c.layout?.absolute && shownSomewhere(c))
    const t = flow[0]
    if (flow.length !== 1 || t?.type !== 'text' || t.role !== 'cta') return
    const words = t.text.trim()
    if (!words || words.length > 40 || words.includes('\n')) return
    const b = retag(fn, 'button')
    b.setAttribute('type', 'button')
    b.classList.add('gl-btn')
    b.setAttribute('data-gl-ink', t.id)
    nodes.set(f.id, b)
    buttons.add(f.id)
  })

  // a card with one destination is clickable as a whole: a frame with a picture (or a
  // ground) whose title or picture links lead to one place keeps one of them, the title,
  // as the link, stretched over the card (its ::after); a second link or a button inside
  // stays above it and works on its own
  const cards = new Map<string, string>()
  walk(page.elements, (f) => {
    if (f.type !== 'group' || !f.autoLayout || reshaped(f) || buttons.has(f.id)) return
    if (f.width > 720 || f.height > 900) return
    const fn = nodes.get(f.id)
    if (!fn || fn.closest(ACTIVE) || fn.parentElement?.closest('[data-gl-card]')) return
    // a hover effect of its own (a lift, a tilt) draws it as a card too
    let picture = !!(fn.hasAttribute('data-ground') || groundOf(f)) || pointed.has(f.id)
    walk(f.children, (c) => {
      if (c.type === 'image' && !c.hidden && c.height >= 80) picture = true
    })
    if (!picture) return
    const active = Array.from(fn.querySelectorAll<HTMLElement>(ACTIVE))
    const own = (x: HTMLElement) => buttons.has(x.getAttribute('data-el-id') ?? '')
    // its destinations: element links on a text or a picture (not a button, not a run)
    const dest = active.filter((x) => {
      const el = byId.get(x.getAttribute('data-el-id') ?? '')
      return (
        x.tagName === 'A' &&
        !x.hasAttribute('data-run') &&
        !own(x) &&
        (el?.type === 'text' || el?.type === 'image')
      )
    })
    if (!dest.length || new Set(dest.map((x) => x.getAttribute('href'))).size !== 1) return
    if (active.some((x) => x.matches('[data-href]'))) return
    const main =
      dest.find((x) => byId.get(x.getAttribute('data-el-id')!)?.type === 'text') ?? dest[0]!
    // what lies between the link and the card leaves the card as the stretched link's box: no
    // frame on the way holds pieces placed on it, unless it covers the card (a card's frame
    // holding its ground inside an outer one): the link is stretched over that frame
    const between: HTMLElement[] = []
    let box: GroupElement = f as GroupElement
    for (
      let n = main.parentElement?.closest<HTMLElement>('[data-el-id]');
      n && n !== fn;
      n = n.parentElement?.closest<HTMLElement>('[data-el-id]') ?? null
    ) {
      const g = byId.get(n.getAttribute('data-el-id')!)
      if (g?.type !== 'group') return
      if (g.children.some((c) => c.layout?.absolute)) {
        if (Math.abs(g.width - f.width) > 2 || Math.abs(g.height - f.height) > 2) return
        box = g
        break
      }
      between.push(n)
    }
    if (box.children.some((c) => c.layout?.absolute && c.type !== 'shape' && c.type !== 'image'))
      return
    fn.setAttribute('data-gl-card', '')
    main.classList.add('gl-stretch')
    for (const n of between) n.classList.add('gl-thru')
    // the same destination once: the others are plain elements under the stretched link
    for (const x of dest)
      if (x !== main) {
        const plain = retag(x, 'div')
        for (const k of [...LINK_ATTRS, 'data-link-page', 'data-link-url']) plain.removeAttribute(k)
        nodes.set(plain.getAttribute('data-el-id')!, plain)
      }
    for (const x of active) if (!dest.includes(x)) x.classList.add('gl-above')
    cards.set(f.id, main.getAttribute('data-el-id')!)
    // a press on the link or a frame between scales the card: scaled, they would hold the
    // stretched ::after to their own box (a scale makes a containing block)
    for (const n of [main, ...between]) press.set(n.getAttribute('data-el-id')!, f.id)
  })

  // a link around links is not a stop of its own (no nested interactive elements)
  for (const n of Array.from(root.querySelectorAll('[data-href]'))) {
    n.removeAttribute('role')
    n.removeAttribute('tabindex')
  }

  // hover effects listen on the link they lie in (a card's, on its stretched link)
  const to = (id: string) => moved.get(id) ?? id
  const linkOf = (id: string) => {
    const n = nodes.get(to(id))
    const l = n?.closest(ACTIVE)
    if (l) return l.getAttribute('data-el-id')
    const card = n?.closest('[data-gl-card]')
    if (card) return cards.get(card.getAttribute('data-el-id')!) ?? null
    // a frame round one destination (a nav item, a card whose link is its button): the link
    const inner = n ? Array.from(n.querySelectorAll<HTMLElement>(ACTIVE)) : []
    const one =
      inner.length &&
      inner.every(
        (x) =>
          x.tagName === 'A' &&
          !x.hasAttribute('data-run') &&
          x.getAttribute('href') === inner[0]!.getAttribute('href'),
      )
    return one ? inner[0]!.getAttribute('data-el-id') : null
  }
  // a press on a box holding links to one place (a list row, a card) plays on its link: what
  // a click there follows
  const heldLink = (id: string) => {
    const held = Array.from(nodes.get(to(id))?.querySelectorAll<HTMLElement>(ACTIVE) ?? [])
    const one = held.length && new Set(held.map((x) => x.getAttribute('href'))).size === 1
    return one ? held[0]!.getAttribute('data-el-id') : null
  }
  // a press group's member outside a link and not holding it (a header's ground pressed with
  // the logo link on it) is not pressed by that link
  const apart = new Set<string>()
  for (const s of timeline.hover ?? [])
    for (const id of s.on ?? [s.id]) {
      const pressed = s.effect === 'tap-press'
      const l = linkOf(id) ?? (pressed ? heldLink(id) : null)
      if (l && l !== to(id)) listen.set(to(id), l)
      const own = nodes.get(to(s.id))
      const ln = l ? nodes.get(l) : null
      if (pressed && own && ln && !ln.contains(own) && !own.contains(ln))
        apart.add(`${to(s.id)}|${to(id)}`)
    }

  // every link without a hover of its own gets its kind's; a press (`tap-press`) plays on
  // pointer down only, so it is not a hover
  const hovered = (timeline.hover ?? [])
    .filter((s) => s.effect !== 'tap-press')
    .flatMap((s) => [s.id, ...(s.on ?? [])].map(to))
  for (const a of Array.from(root.querySelectorAll<HTMLElement>(ACTIVE))) {
    // a link on a run of text (a mail or phone address in a sentence): underlined, unless its
    // text has a hover of its own
    if (a.hasAttribute('data-run')) {
      const t = a.closest('[data-el-id]')
      const tid = t?.getAttribute('data-el-id') ?? ''
      // its text's own hover: the still default waits behind it (linkCss)
      a.classList.add(hovered.includes(tid) ? 'gl-ohr' : 'gl-hr')
      continue
    }
    const id = a.getAttribute('data-el-id')
    if (!id) continue
    // a nav state's hover (the active page's link has none) is CSS: it shows at every level;
    // a weight or colour state may change nothing on hover (its colour the link's own)
    if (a.querySelector('[data-nav]:not([data-nav-on],[data-nav=weight],[data-nav=color])'))
      continue
    // a hover of its own plays only with motion; its kind's still default waits behind it
    const own = hovered.some((h) => {
      const n = nodes.get(h)
      return !!n && (n === a || a.contains(n) || listen.get(h) === id)
    })
    const mark = (kind: Kind) => a.classList.add(own ? `gl-o${kind}` : `gl-${kind}`)
    if (a.tagName === 'BUTTON') {
      mark('hb')
      continue
    }
    const el = byId.get(id)
    let leaves = 0
    let words = 0
    if (el)
      walk([el], (c) => {
        if (c.type === 'group') return
        leaves++
        if (c.type === 'text') words++
      })
    mark(a.hasAttribute('data-ground') ? 'hb' : leaves && words === leaves ? 'ht' : 'hc')
  }

  // a frame's empty box lets the pointer through to what lies under it (a logo placed on a
  // bar under the menu's row): a frame with no ground and nothing of its own to point at;
  // what it holds still takes the pointer, a menu's or an accordion's panel included
  const pass = (els: CanvasElement[]) => {
    for (const f of els) {
      if (f.type !== 'group') continue
      const n = nodes.get(f.id)
      if (
        f.autoLayout &&
        n?.tagName === 'DIV' &&
        !pointed.has(f.id) &&
        !groundOf(f) &&
        !n.matches('[data-ground],[data-fade-ground],[data-gl-card],[data-href]')
      )
        n.classList.add('gl-pass')
      pass(f.children)
    }
  }
  pass(page.elements)

  // plain shapes and straight lines are CSS
  walk(page.elements, (el) => {
    const n = nodes.get(el.id)
    if (!n || drawingMoves(el.id) || n.querySelector('[data-reflection]')) return
    if (el.type === 'shape') {
      const look = plainLook(el, true)
      const svg = n.querySelector<SVGElement>(':scope > div > svg[viewBox="0 0 100 100"]')
      const box = svg?.parentElement
      if (!look || !svg || !box || box.querySelectorAll(':scope > svg').length !== 1) return
      svg.remove()
      if (box.querySelector('[data-fill-tile]'))
        Object.assign(look, { position: 'relative', overflow: 'hidden' })
      box.setAttribute('style', `${box.getAttribute('style') ?? ''};${css(look)}`)
    }
    if (el.type === 'line') {
      const sw = el.strokeWidth
      if (
        el.connector ||
        el.strokeKind ||
        el.strokeCompound ||
        (el.strokeStyle ?? 'solid') !== 'solid'
      )
        return
      if (el.startCap !== 'none' || el.endCap !== 'none' || !(sw > 0) || isNone(el.stroke)) return
      const svg = n.querySelector(':scope > svg')
      if (!svg || svg.querySelectorAll('line').length !== 1 || svg.children.length !== 1) return
      // where the canvas draws the stroke: across the box's middle, its width of the box's height
      const h = Math.max(el.height, sw + 2)
      const bar = n.ownerDocument.createElement('div')
      bar.setAttribute('data-line', '')
      // a stroke under a pixel (a box lower than the stroke) is a pixel of that share's opacity,
      // as the canvas's anti-aliasing draws it
      const thin = (sw * el.height) / h
      bar.setAttribute(
        'style',
        thin < 1
          ? `position:absolute;left:0;width:100%;top:calc(50% - 0.5px);height:1px;opacity:${r2(thin)};background:${el.stroke}`
          : `position:absolute;left:0;width:100%;top:${pct((h - sw) / 2 / h)};height:${pct(sw / h)};background:${el.stroke}`,
      )
      svg.replaceWith(bar)
    }
  })

  // a card lifts as a whole, unless it or what it holds has a hover of its own (then its
  // still default waits behind that hover)
  for (const [cid, lid] of cards) {
    const card = nodes.get(cid)
    const link = nodes.get(lid)
    if (!card || !link) continue
    const mine = hovered.some((h) => h === cid || card.contains(nodes.get(h) ?? null))
    card.classList.add(mine ? 'gl-ohc' : 'gl-hc')
    // the stretched link's own default stays a text's underline; a picture's lift is the card's
    link.classList.remove('gl-hc', 'gl-ohc')
  }

  return {
    markup: tpl.innerHTML,
    moved,
    listen,
    press,
    apart,
    page: buttons.size ? centreLabels(page, buttons) : page,
  }
}

/** shown at some width (hidden on desktop and shown below it counts) */
const shownSomewhere = (c: CanvasElement) =>
  !c.hidden ||
  overrideAt(c.responsive, 'tablet').hidden === false ||
  overrideAt(c.responsive, 'phone').hidden === false

/**
 * A button's label is centred in it (docs/spec/editors.md, Semantic boxes and links): the top
 * and bottom padding even (their mean, so the button's height is kept), the label centred
 * across the frame's height, and along its width where the text is centred or its box sits
 * in the middle of the design.
 */
function centreLabel(f: GroupElement): GroupElement {
  const flow = f.children.filter((c) => !c.layout?.absolute)
  const one = flow.length === 1 ? flow[0]! : null
  const across =
    !!one &&
    one.layout?.width !== 'fill' &&
    ((one.type === 'text' && one.align === 'center') ||
      Math.abs(one.x - (f.width - one.x - one.width)) <= 2)
  const fix = <T extends Partial<AutoLayout>>(
    al: T,
    dir: AutoLayout['direction'],
    all: boolean,
  ): T => {
    const out: Partial<AutoLayout> = { ...al }
    if (al.padding) {
      const v = (al.padding.t + al.padding.b) / 2
      const h = (al.padding.l + al.padding.r) / 2
      out.padding = { ...al.padding, t: v, b: v, ...(across ? { l: h, r: h } : {}) }
    }
    if (all || al.direction || al.justify || al.align) {
      if (dir === 'column') {
        out.justify = 'center'
        if (across) out.align = 'center'
      } else {
        out.align = 'center'
        if (across) out.justify = 'center'
      }
    }
    return out as T
  }
  const base = f.autoLayout!
  const out: GroupElement = { ...f, autoLayout: fix(base, base.direction, true) }
  if (f.responsive) {
    const r: Partial<Record<'tablet' | 'phone', LayoutOverride>> = { ...f.responsive }
    let dir = base.direction
    for (const bp of ['tablet', 'phone'] as const) {
      const o = r[bp]
      dir = o?.autoLayout?.direction ?? dir
      if (o?.autoLayout) r[bp] = { ...o, autoLayout: fix(o.autoLayout, dir, false) }
    }
    out.responsive = r
  }
  return out
}

/** the page with the labels of these buttons centred */
function centreLabels(page: Page, ids: Set<string>): Page {
  const map = (els: CanvasElement[]): CanvasElement[] =>
    els.map((el) => {
      if (el.type !== 'group') return el
      const g = { ...el, children: map(el.children) }
      return ids.has(el.id) && g.autoLayout ? centreLabel(g) : g
    })
  return { ...page, elements: map(page.elements) }
}

/**
 * The frames' grounds and the buttons' hover tint painted (after the colour schemes are
 * written: `paint` writes a declaration's colours as the element `id`'s, as `schemeMarkup`
 * does), on every node that carries them, the copies a menu or the call-to-action bar made
 * included.
 */
export function paintGrounds(
  markup: string,
  page: Page,
  paint: (css: string, id: string) => string = (c) => c,
): string {
  if (!/data-(ground|gl-ink|fade-ground)=/.test(markup)) return markup
  const byId = new Map<string, CanvasElement>()
  walk(page.elements, (el) => byId.set(el.id, el))
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(markup)
  for (const n of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-ground]'))) {
    const g = byId.get(n.getAttribute('data-ground')!)
    const look = g?.type === 'shape' ? plainLook(g, false, g.opacity ?? 1) : null
    if (g && look)
      n.setAttribute('style', `${n.getAttribute('style') ?? ''};${paint(css(look), g.id)}`)
  }
  // as designed in both schemes, as the picture over it is
  for (const n of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-fade-ground]')))
    n.style.setProperty('background-color', n.getAttribute('data-fade-ground')!)
  for (const n of Array.from(tpl.content.querySelectorAll<HTMLElement>('[data-gl-ink]'))) {
    const t = byId.get(n.getAttribute('data-gl-ink')!)
    n.removeAttribute('data-gl-ink')
    if (t?.type !== 'text' || typeof t.color !== 'string' || isNone(t.color)) continue
    const ink = /^color:(.*)$/.exec(paint(`color:${t.color}`, t.id))?.[1]
    if (ink) n.style.setProperty('--gl-ink', ink)
  }
  return tpl.innerHTML
}

/**
 * The timeline after `semanticMarkup`: a ground's steps play on its frame (dropped when the
 * frame has steps of its own), and hover effects listen on the link they lie in.
 */
export function retargetTimeline(
  t: Timeline,
  moved: Map<string, string>,
  listen: Map<string, string>,
  press: Map<string, string> = new Map(),
  apart: Set<string> = new Set(),
): Timeline {
  if (!moved.size && !listen.size && !press.size && !apart.size) return t
  const own = new Set(allSteps(t).map((s) => s.id))
  const drop = new Set([...moved].filter(([, f]) => own.has(f)).map(([g]) => g))
  const to = (id: string) => moved.get(id) ?? id
  const map = (s: Step): Step[] =>
    drop.has(s.id) ? [] : [moved.has(s.id) ? { ...s, id: to(s.id) } : s]
  const list = (l?: Step[]) => l?.flatMap(map)
  const out: Timeline = {
    ...t,
    auto: t.auto.flatMap(map),
    clicks: t.clicks.map((c) => c.flatMap(map)),
  }
  for (const k of ['camera', 'loops', 'scroll', 'scrub'] as const) if (t[k]) out[k] = list(t[k])
  if (t.hover)
    out.hover = t.hover.flatMap(map).map((s) => {
      const on = [
        ...new Set(
          (s.on ?? [s.id])
            .filter((x) => !drop.has(x))
            .map(to)
            .filter((x) => !apart.has(`${s.id}|${x}`))
            .map((x) => listen.get(x) ?? x),
        ),
      ]
      // a press inside a card plays on the card, on its link's press
      const card = s.effect === 'tap-press' ? press.get(s.id) : undefined
      if (card) return { ...s, id: card, on }
      return on.length === 1 && on[0] === s.id && !s.on ? s : { ...s, on }
    })
  if (t.pins) out.pins = t.pins.filter((p) => !drop.has(p.id)).map((p) => ({ ...p, id: to(p.id) }))
  return out
}
