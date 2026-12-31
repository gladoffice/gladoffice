// SPDX-License-Identifier: Apache-2.0
// What the renderer draws for an element's effects (docs/spec/motion.md, 9.7, Parts): text
// marks on the runs, tape strips, a route's follower, a sheen band, a hover fill and the
// hand-drawn boil's filters. Each is drawn in its final state, so static exports show it;
// the player moves it as a part of its step.
import { roundedRectRadius } from '../data/adjust'
import { shapeGeometry } from '../data/shapes'
import type {
  CanvasElement,
  ElementAnimation,
  ShapeElement,
  TextElement,
  TextParagraph,
} from '../types'
import { connectorPath } from '../utils/connectors'
import { maskClipPath, maskOutline } from '../utils/mask'
import { scalePath } from '../utils/pathCommands'
import { textParagraphs } from '../text/runs'
import { effectsOf } from './effects'
import { effectOf } from './effects/index'
import { sheenShare } from './effects/sheen'
import { fnv1a, mulberry32 } from './random'
import { firstColour, formatColor, parseColor } from '../utils/color'

type Params = Record<string, number | string | boolean>

/** the effects whose parts MotionParts.svelte draws */
const DRAWN_PARTS = new Set([
  'tape',
  'route-draw',
  'sheen',
  'hover-fill',
  'line-boil',
  'carve',
  'hover-tilt',
  // the gallery effects (docs/spec/motion.md, 9.13)
  'slider-reveal',
  // batch 4: the turntable's glint (docs/spec/motion.md, 9.14)
  'turntable-3d',
  // the signature effects: the pixelation filters (docs/spec/motion.md, 9.17)
  'pixel-resolve',
])

/** does the element have an effect that adds parts to it */
export const hasParts = (el: Pick<CanvasElement, 'animation' | 'animations'>) =>
  effectsOf(el).some((a) => DRAWN_PARTS.has(a.effect))

const GLOWS = new Set<string>(['neon-on', 'neon-hum', 'fire-flicker', 'glow-up'])
/**
 * The colour an effect's glow takes, set on the element's own box: the glow is drawn there in
 * `currentColor`, and a text's colour is set on a node inside it
 */
export function glowColor(el: CanvasElement): string | undefined {
  if (!effectsOf(el).some((a) => GLOWS.has(a.effect))) return undefined
  if (el.type === 'text') return el.color
  if (el.type !== 'shape') return undefined
  return firstColour(el.fill !== 'transparent' ? el.fill : el.stroke) || undefined
}

/** the element's first effect of `id`, with its parameters (the effect's defaults under its own) */
export function effectParams(
  el: Pick<CanvasElement, 'animation' | 'animations'>,
  id: ElementAnimation['effect'],
): Params | null {
  const a = effectsOf(el).find((x) => x.effect === id)
  return a ? { ...effectOf(id).params, ...a.params } : null
}

/** an element's own stroke as path data in its box (px): a line, a connector, a shape */
export function strokeRoute(el: CanvasElement): string | undefined {
  if (el.type === 'line') {
    if (el.connector) return connectorPath(el)
    const y = Math.round(el.height * 50) / 100
    return `M0 ${y}L${Math.round(el.width * 100) / 100} ${y}`
  }
  // a shape's stroked outline (a preset's own line, as an arc's) is drawn in a 0–100 box
  // stretched over the element (ShapeBody)
  if (el.type === 'shape') {
    const geometry = shapeGeometry(el)
    return scalePath(geometry.line ?? geometry.d, el.width / 100, el.height / 100)
  }
  return undefined
}

/**
 * What an effect knows of the element's own stroke (EffectContext `route`, `drawn`): an
 * entrance and the same effect scrubbed by scroll alike (docs/spec/motion.md, 9.21)
 */
export function strokeOf(el: CanvasElement): { route?: string; drawn?: true } {
  const route = strokeRoute(el)
  const drawn = (el.type === 'line' || el.type === 'shape') && !!el.strokeKind
  return { ...(route ? { route } : {}), ...(drawn ? { drawn: true as const } : {}) }
}

/**
 * The element's outline as a CSS `clip-path` (EffectContext `clip`, docs/spec/motion.md,
 * 9.20): a shape's outline, a picture's mask, else its corner radius; nothing for a plain
 * rectangle or another element.
 */
export function outlineClip(el: CanvasElement): { clip?: string } {
  if (el.type === 'image') {
    const mask = maskOutline(el)
    if (mask) return { clip: maskClipPath(mask) }
    if (el.radius === 'circle') return { clip: 'ellipse(50% 50% at 50% 50%)' }
    return el.radius > 0 ? { clip: `inset(0 round ${el.radius}px)` } : {}
  }
  const d =
    el.type === 'shape' ? scalePath(shapeGeometry(el).d, el.width / 100, el.height / 100) : ''
  return d ? { clip: maskClipPath({ d }) } : {}
}

/** the hand-drawn boil's filter id for an element's frame (the player writes the same) */
export const boilId = (id: string, frame: number) => `gb-${id.replace(/[^\w-]/g, '_')}-${frame}`

/** the carve's lighting filter id for an element's frame (batch 3, 9.12; the player writes the same) */
export const carveId = (id: string, frame: number) => `gc-${id.replace(/[^\w-]/g, '_')}-${frame}`

/** an SVG as a CSS image */
export const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`

/** a seeded wavy line across a 1000 × 100 box at height `y`, `amount` units up and down */
function wave(seed: number, y: number, amount: number): string {
  const r = mulberry32(seed)
  let d = `M0 ${y}`
  for (let i = 1; i <= 8; i++)
    d += `Q${i * 125 - 62} ${(y + (r() * 2 - 1) * amount).toFixed(1)} ${i * 125} ${y}`
  return d
}

/** the underline's look: `style` straight, double, hand, stitch or chalk */
function underlineSvg(style: string, color: string, width: number, seed: number): string {
  const line = (d: string, w: number, extra = '') =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" vector-effect="non-scaling-stroke" stroke-linecap="round"${extra}/>`
  const body =
    style === 'double'
      ? line('M0 86H1000', width * 0.6) + line('M0 97H1000', width * 0.6)
      : style === 'hand'
        ? line(wave(seed, 93, 3), width)
        : style === 'stitch'
          ? line('M0 94H1000', width, ` stroke-dasharray="${width * 3} ${width * 2}"`)
          : style === 'chalk'
            ? line(
                wave(seed, 93, 2),
                width,
                ` stroke-dasharray="${width * 5} ${width}" opacity="0.85"`,
              )
            : line('M0 94H1000', width)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 100" preserveAspectRatio="none">${body}</svg>`
}

/** a marker stroke: skewed, with a rough seeded end */
export function markerSvg(color: string, opacity: number, skew: number, seed: number): string {
  const r = mulberry32(seed)
  // the skew moves the top edge against the bottom one
  const lean = Math.tan((skew * Math.PI) / 180) * 60 * 10
  const end = [30, 45, 60, 75, 90].map((y) => `${(988 + r() * 12).toFixed(1)} ${y}`)
  const points = [`${Math.max(0, -lean)} 30`, ...end, `${Math.max(0, lean)} 92`]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 100" preserveAspectRatio="none"><polygon points="${points.join(' ')}" fill="${color}" fill-opacity="${opacity}"/></svg>`
}

/**
 * An underline's stroke in px from its `width` (motion.md, 9.32): a share of the font size
 * (0.06 em); a value above 0.3 is taken as px (no underline is a third of an em thick); never
 * thicker than 0.15 em, so it stays under the letters; at least 1 px.
 */
export function underlinePx(width: number, fontSize: number): number {
  const w = Number.isFinite(width) && width > 0 ? width : 0.06
  const px = w > 0.3 ? w : w * fontSize
  return Math.max(1, Math.round(Math.min(px, 0.15 * fontSize) * 10) / 10)
}

const MARKS = ['highlighter', 'underline-draw', 'hover-underline'] as const

/**
 * The text mark the runs carry (a highlight or an underline) as CSS for each run span,
 * shown as at rest: a highlight and a drawn underline in full, a hover underline not yet.
 * The player animates its `background-size` (`mark`). Null without one.
 */
export function textMark(el: TextElement): string | null {
  const id = MARKS.find((m) => effectParams(el, m))
  if (!id) return null
  const p = effectParams(el, id)!
  const seed = fnv1a(el.id)
  const image =
    id === 'highlighter'
      ? markerSvg(String(p.color), Number(p.opacity), Number(p.skew), seed)
      : underlineSvg(String(p.style), el.color, underlinePx(Number(p.width), el.fontSize), seed)
  return [
    `background-image:${svgUrl(image)}`,
    'background-repeat:no-repeat',
    'background-position:0 0',
    `background-size:${id === 'hover-underline' ? 0 : 100}% 100%`,
    '-webkit-box-decoration-break:slice',
    'box-decoration-break:slice',
  ].join(';')
}

/**
 * The sheen's copy of a text (docs/spec/motion.md, 9.20): the box draws no glyphs, shadows,
 * strokes, fills or decorations of its own; only the runs' band shows, through their glyphs.
 */
export const SHEEN_COPY = [
  'color:transparent',
  '-webkit-text-fill-color:transparent',
  'text-shadow:none',
  '-webkit-text-stroke:0',
  'text-decoration:none',
  'background-color:transparent',
  'pointer-events:none',
  'user-select:none',
].join(';')

/**
 * A run's style in the sheen's copy of a text: the band at the right end of a background
 * clipped to the run's glyphs, sliced per line, empty at rest (the player grows it, `mark`).
 * Null when the text has no sheen of its own or is warped (it keeps the box band).
 */
export function sheenRunCss(el: TextElement): string | null {
  const p = el.warp ? null : effectParams(el, 'sheen')
  if (!p) return null
  const share = sheenShare(p.band)
  const pct = (n: number) => `${Math.round(n * 1000) / 10}%`
  const band = `linear-gradient(${90 + (Number(p.angle) || 0)}deg,transparent ${pct(1 - share)},rgba(255,255,255,0.75) ${pct(1 - share / 2)},transparent 100%)`
  return [
    SHEEN_COPY,
    `background-image:${band}`,
    'background-repeat:no-repeat',
    'background-position:0 0',
    'background-size:0% 100%',
    '-webkit-background-clip:text',
    'background-clip:text',
    '-webkit-box-decoration-break:clone',
    'box-decoration-break:clone',
  ].join(';')
}

/** where the tape strips go: one or two corners, seeded by the element's id */
export function tapeStrips(el: Pick<CanvasElement, 'id' | 'width' | 'height'>) {
  const r = mulberry32(fnv1a(`${el.id}:tape`))
  const corners = [
    { x: 0, y: 0, turn: -40 },
    { x: 1, y: 0, turn: 40 },
    { x: 0, y: 1, turn: 40 },
    { x: 1, y: 1, turn: -40 },
  ]
  const first = Math.floor(r() * 4)
  const picked = r() < 0.5 ? [first] : [first, 3 - first]
  const length = Math.max(36, Math.min(160, 0.32 * Math.min(el.width, el.height) + 20))
  return picked.map((i) => {
    const c = corners[i]!
    return {
      x: c.x * el.width,
      y: c.y * el.height,
      length,
      thickness: Math.round(length * 0.3),
      turn: c.turn + (r() * 2 - 1) * 8,
    }
  })
}

/** a strip's torn ends as a clip polygon (a few seeded teeth at each end) */
export function tornEnds(seed: number): string {
  const r = mulberry32(seed)
  const left = [0, 25, 50, 75, 100].map((y) => `${(r() * 4).toFixed(1)}% ${y}%`)
  const right = [100, 75, 50, 25, 0].map((y) => `${(96 + r() * 4).toFixed(1)}% ${y}%`)
  return `polygon(${[...left, ...right].join(',')})`
}

/** a colour at `alpha` (a #rgb or #rrggbb colour; other colours as they are) */
export function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1]
  if (!hex) return color
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
  const n = parseInt(full, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

/** a hover fill's colour: `color` at its own alpha times `opacity` (motion.md, 9.32) */
export function hoverFillColour(color: string, opacity: unknown = 1): string {
  const o = Number(opacity)
  const c = parseColor(color)
  if (!c || !Number.isFinite(o) || o >= 1) return color
  return formatColor({ ...c, a: c.a * Math.max(0, o) })
}

/** `color` mixed onto white by `alpha`: an opaque colour that looks like it (PowerPoint's highlight) */
function onWhite(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1]
  if (!hex) return color
  const n = parseInt(hex, 16)
  const mix = (c: number) => Math.round(255 + (c - 255) * alpha)
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((c) => mix(c).toString(16).padStart(2, '0'))
    .join('')}`
}

/**
 * The text box as its marks leave it, for formats without them (PowerPoint): a highlighter
 * as the runs' highlight, a drawn underline as the box's underline.
 */
export function marksAsRuns(el: TextElement): TextElement {
  const highlight = effectParams(el, 'highlighter')
  const underline = effectParams(el, 'underline-draw')
  if (!highlight && !underline) return el
  const out: TextElement = { ...el }
  if (underline) out.underline = true
  if (highlight) {
    const color = onWhite(String(highlight.color), Number(highlight.opacity))
    out.paragraphs = textParagraphs(el).map((p): TextParagraph => ({
      ...p,
      runs: p.runs.map((r) => ({ ...r, highlight: color })),
    }))
  }
  return out
}

/** the outline a hover fill follows (docs/spec/motion.md, 9.33): CSS of the fill's own box */
interface FillOutline {
  radius?: string
  /** a stretched SVG mask for any other outline */
  mask?: string
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1

/** a shape's outline as a hover fill's radius, or a mask for any other outline (`{}`: square) */
function shapeOutline(s: ShapeElement): FillOutline | null {
  if (!s.path && !s.adjust) {
    if (s.shapeId === 'rect') return {}
    if (s.shapeId === 'pill') return { radius: '9999px' }
    if (s.shapeId === 'circle') return { radius: '50%' }
    if (s.shapeId === 'rounded-rect')
      return { radius: `${Math.round(roundedRectRadius(s.width, s.height) * 100) / 100}px` }
  }
  // a flipped outline that is not symmetric would need the flip: the box, as before
  if (s.flipH || s.flipV) return {}
  const { d, fillRule } = shapeGeometry(s)
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'><path d='${d}'${fillRule ? ` fill-rule='${fillRule}'` : ''}/></svg>`
  return { mask: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` }
}

const holds = (g: CanvasElement, e: CanvasElement) =>
  g.x <= e.x + 1 &&
  g.y <= e.y + 1 &&
  g.x + g.width >= e.x + e.width - 1 &&
  g.y + g.height >= e.y + e.height - 1

/**
 * The button `el` lies on: the topmost shape before it in `siblings` that holds it whole and
 * holds no other text, picture or group (a card or a band holding more is not its button).
 */
function groundOf(el: CanvasElement, siblings: readonly CanvasElement[]): ShapeElement | null {
  const i = siblings.indexOf(el)
  for (let k = i - 1; k >= 0; k--) {
    const s = siblings[k]!
    if (s.hidden || !holds(s, el)) continue
    if (s.type !== 'shape' || s.rotation || el.rotation) return null
    const centre = (e: CanvasElement) => [e.x + e.width / 2, e.y + e.height / 2] as const
    const crowded = siblings.some((o, j) => {
      if (j === i || o.hidden || (o.type !== 'text' && o.type !== 'image' && o.type !== 'group'))
        return false
      const [cx, cy] = centre(o)
      return cx >= s.x && cx <= s.x + s.width && cy >= s.y && cy <= s.y + s.height
    })
    return crowded ? null : s
  }
  return null
}

/**
 * The button a text's hover fill covers (docs/spec/motion.md, 9.33): the shape it lies on
 * among `siblings` (holding it whole and no other text, picture or group). A text with a box
 * colour of its own keeps its fill (it lies over that colour).
 */
export function fillGround(
  el: CanvasElement,
  siblings: readonly CanvasElement[],
): ShapeElement | null {
  if (el.type !== 'text' || el.backgroundColor || !effectParams(el, 'hover-fill')) return null
  return groundOf(el, siblings)
}

/** the text whose hover fill the shape `ground` draws (its button), if any */
export function groundFillOf(
  ground: CanvasElement,
  siblings: readonly CanvasElement[],
): TextElement | null {
  if (ground.type !== 'shape') return null
  for (const t of siblings)
    if (t.type === 'text' && holds(ground, t) && fillGround(t, siblings) === ground) return t
  return null
}

/**
 * The outline a hover fill follows (docs/spec/motion.md, 9.33): a shape's own (pill, rounded
 * corners, circle, any other as a mask; a button's fill drawn for its text too), a picture's
 * corner radius, a group's ground that covers it. Null: the element's own square box.
 */
export function hoverFillOutline(el: CanvasElement): FillOutline | null {
  const some = (o: FillOutline | null) => (o && Object.keys(o).length ? o : null)
  if (el.type === 'shape') return some(shapeOutline(el))
  if (el.type === 'image') {
    if (el.mask) return null
    if (el.radius === 'circle') return { radius: '50%' }
    return el.radius > 0 ? { radius: `${el.radius}px` } : null
  }
  if (el.type === 'group') {
    const g = el.children.find(
      (c): c is ShapeElement =>
        c.type === 'shape' &&
        !c.hidden &&
        !c.rotation &&
        near(c.x, 0) &&
        near(c.y, 0) &&
        near(c.width, el.width) &&
        near(c.height, el.height),
    )
    return g ? some(shapeOutline(g)) : null
  }
  return null
}
