// SPDX-License-Identifier: Apache-2.0
// What an effect does to its element at one moment (docs/spec/motion.md, 1.7), relative to
// the element at rest: the sampler, the live player and the video export read the same
// numbers.
import { easing, type Ease } from './easing'

export interface MotionFrame {
  /** a factor on the element's own opacity */
  opacity?: number
  /** a move in page px */
  x?: number
  y?: number
  /** a move in % of the target's own box (page transitions) */
  xp?: number
  yp?: number
  /** a factor on the element's size, about its centre */
  scale?: number
  /** degrees clockwise, on top of the element's own rotation */
  rotate?: number
  /** clip-path inset(top right bottom left), each in % of the box */
  inset?: [number, number, number, number]
  /** clip-path circle(r at cx cy), each in % */
  circle?: [number, number, number]
  // ── masks, filters and clips of the batch 1 effects (docs/spec/motion.md, 9.7)
  /** a factor on the element's height, on top of `scale` */
  sy?: number
  /** filter: blur in px, brightness, contrast, grayscale, sepia, saturate, hue-rotate (deg) */
  blur?: number
  bright?: number
  contrast?: number
  gray?: number
  sepia?: number
  sat?: number
  hue?: number
  /** filter: a glow in the text colour (px) and a drop shadow [y px, blur px, alpha] */
  glow?: number
  shadow?: [number, number, number]
  /** clip-path polygon: x, y pairs in % of the box (give both ends: there is no rest) */
  poly?: number[]
  /** a soft radial mask: [radius px, cx %, cy %, feather %] (give both ends) */
  spot?: [number, number, number, number]
  /** a generated mask's frame, 0–1 (the step's `mask`, pieces.ts) */
  mk?: number
}

/** a frame at `o` (0–1) of the effect's run */
export interface MotionKeyframe extends MotionFrame {
  o: number
}

export type FrameProp = keyof MotionFrame

/** each property at rest: what a missing first or last keyframe stands for */
export const REST: Required<Omit<MotionFrame, 'inset' | 'circle' | 'shadow' | 'poly' | 'spot'>> & {
  inset: [number, number, number, number]
  circle: [number, number, number]
  shadow: [number, number, number]
  poly: number[]
  spot: [number, number, number, number]
} = {
  opacity: 1,
  x: 0,
  y: 0,
  xp: 0,
  yp: 0,
  scale: 1,
  rotate: 0,
  inset: [0, 0, 0, 0],
  circle: [75, 50, 50],
  sy: 1,
  blur: 0,
  bright: 1,
  contrast: 1,
  gray: 0,
  sepia: 0,
  sat: 1,
  hue: 0,
  glow: 0,
  shadow: [0, 0, 0],
  poly: [],
  spot: [0, 50, 50, 0],
  mk: 1,
}

const PROPS: FrameProp[] = [
  'opacity',
  'x',
  'y',
  'xp',
  'yp',
  'scale',
  'rotate',
  'inset',
  'circle',
  // batch 1 (9.7)
  'sy',
  'blur',
  'bright',
  'contrast',
  'gray',
  'sepia',
  'sat',
  'hue',
  'glow',
  'shadow',
  'poly',
  'spot',
  'mk',
]

/** the properties a list of keyframes animates */
export function propsOf(frames: readonly MotionFrame[]): FrameProp[] {
  return PROPS.filter((p) => frames.some((f) => f[p] !== undefined))
}

/**
 * The keyframes with explicit ends, as CSS reads keyframes that leave out `from` or `to`:
 * a property missing at 0 or 1 is at rest there.
 */
export function withEnds(frames: readonly MotionKeyframe[]): MotionKeyframe[] {
  const props = propsOf(frames)
  const sorted = [...frames].sort((a, b) => a.o - b.o)
  const first = sorted[0]?.o === 0 ? { ...sorted.shift()! } : { o: 0 }
  const last = sorted.at(-1)?.o === 1 ? { ...sorted.pop()! } : { o: 1 }
  for (const p of props) {
    if (first[p] === undefined) (first as Record<string, unknown>)[p] = REST[p]
    if (last[p] === undefined) (last as Record<string, unknown>)[p] = REST[p]
  }
  return [first, ...sorted, last]
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k

/**
 * The frame at progress `p` (0–1) of keyframes with explicit ends: each property moves
 * between the keyframes that set it, `ease` applied to each segment (as CSS applies
 * `animation-timing-function`), after `curve` is applied to the whole run (as a Web
 * Animations effect easing).
 */
export function frameAt(
  frames: readonly MotionKeyframe[],
  p: number,
  ease: Ease = easing('linear'),
  curve?: Ease,
): MotionFrame {
  const q = curve ? curve(Math.min(1, Math.max(0, p))) : Math.min(1, Math.max(0, p))
  const out: MotionFrame = {}
  for (const prop of propsOf(frames)) {
    const stops = frames.filter((f) => f[prop] !== undefined)
    let i = 0
    while (i < stops.length - 2 && q >= stops[i + 1]!.o) i++
    const a = stops[i]!
    const b = stops[Math.min(i + 1, stops.length - 1)]!
    const span = b.o - a.o
    const k = span > 0 ? ease(Math.min(1, Math.max(0, (q - a.o) / span))) : 1
    const va = a[prop]!
    const vb = b[prop]!
    ;(out as Record<string, unknown>)[prop] = Array.isArray(va)
      ? (va as number[]).map((v, j) => mix(v, (vb as number[])[j]!, k))
      : mix(va as number, vb as number, k)
  }
  return out
}

/**
 * Frames on one element combined in the order their animations started: later ones replace
 * a property (as the browser composites animations), `add` frames add their move and
 * multiply their scale on top (the camera and scroll parallax).
 */
export function combine(frames: readonly { frame: MotionFrame; add?: boolean }[]): MotionFrame {
  const out: MotionFrame = {}
  for (const { frame, add } of frames)
    for (const prop of propsOf([frame])) {
      const v = frame[prop]
      const was = out[prop]
      if (add && typeof v === 'number' && typeof was === 'number')
        (out as Record<string, number>)[prop] = prop === 'scale' ? was * v : was + v
      else (out as Record<string, unknown>)[prop] = v
    }
  return out
}

/** a frame that leaves the element as it is */
export function isRest(frame: MotionFrame, tolerance = 1e-6): boolean {
  return propsOf([frame]).every((p) => {
    const v = frame[p]!
    const r = REST[p]
    return Array.isArray(v)
      ? v.every((n, i) => Math.abs(n - (r as number[])[i]!) <= tolerance)
      : Math.abs((v as number) - (r as number)) <= tolerance
  })
}
