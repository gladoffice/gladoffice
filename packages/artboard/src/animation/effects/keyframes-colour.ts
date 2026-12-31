// SPDX-License-Identifier: Apache-2.0
// Colour keyframes (docs/spec/motion/custom-motion-extras.md, 12.9): a Custom motion
// keyframe's `fillColor`, `strokeColor` and `stopColors`, mixed in OKLab (the alpha
// linearly) and carried in the frame as sRGB numbers (`fc`, `sc`, `gc`), with the element's
// own colours on the compiled step (`Step.paint`) so every renderer finds the same nodes.
import type { CanvasElement } from '../../types'
import { parseColor } from '../../utils/color'
import { isGradient } from '../../utils/fills'
import { hexToOklch, oklchToHex } from '../../utils/ramp'
import { isPlainColor } from '../../text/runs'
import type { MotionKeyframe } from '../frame'
import type { Step, Timeline } from '../timeline-types'

/** the colour fields a keyframe may name, and the frame field each becomes */
export const COLOUR_FIELDS = { fillColor: 'fc', strokeColor: 'sc', stopColors: 'gc' } as const

/** the most stops `stopColors` lists */
export const MAX_STOPS = 32

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i
/** a colour a keyframe keeps: `#rgb`, `#rrggbb` or `#rrggbbaa` */
export const isHexColour = (v: unknown): v is string => typeof v === 'string' && HEX.test(v)

/** a list of 1–32 hex colours of `n` (absent: any) stops, or null */
export function stopList(v: unknown, n?: number): string[] | null {
  if (!Array.isArray(v) || !v.length || v.length > MAX_STOPS || !v.every(isHexColour)) return null
  return n === undefined || v.length === n ? (v as string[]) : null
}

/** a hex colour in OKLab with its alpha: [L, a, b, alpha] */
export function toLab(hex: string): number[] {
  const [l, c, h] = hexToOklch(hex)
  const r = (h * Math.PI) / 180
  return [l, c * Math.cos(r), c * Math.sin(r), parseColor(hex)?.a ?? 1]
}

/** [L, a, b, alpha] as sRGB numbers [r, g, b, a] (0–255 whole, alpha to 3 places) */
export function fromLab([l, a, b, alpha]: number[]): number[] {
  const h = ((Math.atan2(b!, a!) * 180) / Math.PI + 360) % 360
  const p = parseColor(oklchToHex([Math.min(1, Math.max(0, l!)), Math.hypot(a!, b!), h]))!
  return [p.r, p.g, p.b, Math.round(Math.min(1, Math.max(0, alpha!)) * 1000) / 1000]
}

/** a list of colours (one or several) as OKLab numbers, four a colour */
export const labs = (v: string | readonly string[]): number[] =>
  (typeof v === 'string' ? [v] : v).flatMap(toLab)

/** OKLab numbers (four a colour) as the frame's sRGB numbers */
export function rgbs(lab: readonly number[]): number[] {
  const out: number[] = []
  for (let i = 0; i + 3 < lab.length; i += 4) out.push(...fromLab(lab.slice(i, i + 4)))
  return out
}

/** sRGB numbers [r, g, b, a] as a CSS colour (the player writes the same) */
export const cssColour = (c: readonly number[], i = 0): string =>
  `rgba(${Math.round(c[i]!)},${Math.round(c[i + 1]!)},${Math.round(c[i + 2]!)},${c[i + 3]})`

const FRAME = Object.values(COLOUR_FIELDS)

/**
 * What the element can paint with colour keyframes (12.9): its own colours as the
 * renderers find them, or null when it paints none of the fields its keyframes name.
 */
export function paintOf(el: CanvasElement, frames: readonly MotionKeyframe[]): Step['paint'] {
  const named = new Set(FRAME.filter((f) => frames.some((k) => k[f] !== undefined)))
  if (!named.size) return undefined
  const paint: NonNullable<Step['paint']> = {}
  const plain = (c: unknown): c is string =>
    isPlainColor(c) && !/^(transparent|none|currentcolor)$/i.test(c)
  if (el.type === 'shape') {
    const own = !el.fillImage && !el.fillPattern && !el.fillSketch
    if (named.has('fc') && own && plain(el.fill)) paint.fill = el.fill
    if (named.has('sc') && el.strokeWidth > 0 && !el.strokeGradient && plain(el.stroke))
      paint.stroke = el.stroke
    const stops = own && isGradient(el.fill) ? el.fill.stops.length : 0
    const listed = frames.find((k) => k.gc)?.gc?.length
    if (named.has('gc') && stops && listed === stops * 4) paint.stops = stops
  } else if (el.type === 'text') {
    if (named.has('fc') && plain(el.color)) Object.assign(paint, { fill: el.color, text: true })
  } else if (el.type === 'line') {
    if (named.has('sc') && el.strokeWidth > 0 && plain(el.stroke))
      Object.assign(paint, { stroke: el.stroke, line: true })
  }
  return Object.keys(paint).length ? paint : undefined
}

/** the fill or text colour and the outline colour the element can paint */
export const paintable = (el: CanvasElement): Step['paint'] =>
  paintOf(el, [{ o: 0, fc: [], sc: [] }])

/** keyframes without the colour fields `paint` does not paint (a new list where it changes) */
export function paintedFrames(frames: MotionKeyframe[], paint: Step['paint']): MotionKeyframe[] {
  const drop = FRAME.filter(
    (f) => !(f === 'fc' ? paint?.fill : f === 'sc' ? paint?.stroke : paint?.stops),
  )
  if (!drop.some((f) => frames.some((k) => k[f] !== undefined))) return frames
  return frames.map((k) => {
    const out = { ...k }
    for (const f of drop) delete out[f]
    return out
  })
}

/** a step's colour, painted or not: without the colour fields and the element's colours */
export function unpainted(step: Pick<Step, 'kf' | 'paint'>): void {
  if (step.kf) step.kf = paintedFrames(step.kf, undefined)
  delete step.paint
}

/** the own colours the colour steps on element `id` paint (Step.paint, merged), or undefined */
export function paintOn(timeline: Timeline, id: string): Step['paint'] {
  let out: Step['paint']
  for (const group of [timeline.auto, ...timeline.clicks, timeline.loops ?? []])
    for (const s of group) if (s.id === id && s.paint) out = { ...out, ...s.paint }
  return out
}
