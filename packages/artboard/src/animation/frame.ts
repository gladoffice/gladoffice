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
  /** clip-path ellipse(rx ry at cx cy), each in % (motion/masks-blend.md 10.3) */
  ellipse?: [number, number, number, number]
  /** the inset clip's corner radius, page px (10.3) */
  round?: number
  // the humour effects' fields (docs/spec/motion.md, 9.8)
  /** filter: blur in px, saturate and contrast as factors, hue-rotate in degrees */
  blur?: number
  saturate?: number
  contrast?: number
  hue?: number
  /** a vertical scale factor, the horizontal its inverse (squash and stretch keep volume) */
  squash?: number
  /** clip-path polygon: x y pairs in % of the box (both ends given, the same count) */
  polygon?: number[]
  /** a page offset in px [x, y]: the page shakes, the element does not */
  shake?: [number, number]
  // batch 1, part 1 (docs/spec/motion.md, 9.7)
  /** px the element is lifted: a soft drop shadow below it */
  lift?: number
  /** two colour plates offset by (dx, dy) px and (−dx, −dy): misregistration */
  plates?: [number, number]
  /** a part's stroke drawn so far, along its length (0–1) */
  draw?: number
  /** where its drawn stretch starts (0–1; `draw` its end): a draw range (build-foundation.md) */
  drawFrom?: number
  /** a text mark (highlight, underline) shown so far, in reading order (0–1) */
  mark?: number
  /** a factor on a part's fill opacity */
  fill?: number
  /** the hand-drawn boil's frame (0, 1, 2 …); −1: none */
  boil?: number
  // batch 1, part 2: masks, pictures and text (docs/spec/motion.md, 9.9)
  /** a factor on the element's height alone (a pop-up standing up, a flap flipping) */
  sy?: number
  /** filter: brightness as a factor, grayscale and sepia as amounts (0–1) */
  bright?: number
  gray?: number
  sepia?: number
  /** filter: a glow in the text colour, px */
  glow?: number
  /** a soft radial mask: [radius px, cx %, cy %, feather %] (both ends given) */
  spot?: [number, number, number, number]
  /** a generated mask's frame, 0–1 (the step's `mask`, pieces.ts) */
  mk?: number
  // batch 2: charts, particles, morph and transitions (docs/spec/motion.md, 9.10)
  /** a turn about the x or y axis, degrees, in perspective (`pz` px, else 1600) */
  rx?: number
  ry?: number
  pz?: number
  /** a factor on the element's width alone (a bar racing) */
  sx?: number
  /** a shape's outline as x y pairs in its 0–100 box (its `outline` part's `d`) */
  pts?: number[]
  // batch 3, the app and material half (docs/spec/motion.md, 9.12)
  /** the carve's lighting filter frame (0, 1, 2 …); −1: none */
  carve?: number
  // the gallery effects (docs/spec/motion.md, 9.13)
  /** a shear in degrees along x and y, after the element's own rotation (a poster slam) */
  skew?: [number, number]
  /**
   * factors on the width and height along the element's own sides, after its own rotation
   * (`sx` and `sy` are along the page's): PowerPoint's presets (pptx-mapping.md)
   */
  wh?: [number, number]
  // batch 4: shader backgrounds and variable axes (docs/spec/motion.md, 9.14)
  // the look of a text's letters (docs/spec/pptx-mapping.md, Text styles), on segments only
  /** a factor on the letter's size, the text laid out again */
  fs?: number
  /** its weight: 1 bold, −1 regular, 0 its own */
  fw?: number
  /** underlined: 1 */
  ul?: number
  /** the phase (0–1) of a loop its runtime piece draws itself: a shader's frame, a lens's place */
  ph?: number
  /** how far a text's axes have moved from the effect's `from` to the text's own (0–1) */
  ax?: number
  // the signature effects (docs/spec/motion.md, 9.17)
  /** a hard black offset shadow, px down and right (stomp) */
  hard?: number
  // colour keyframes (docs/spec/motion/custom-motion-extras.md, 12.9): sRGB [r, g, b, a],
  // 0–255 and 0–1, painted on the element's own nodes (Step.paint); no rest (they hold)
  /** the fill or text colour */
  fc?: number[]
  /** the outline or line colour */
  sc?: number[]
  /** the gradient fill's stops, four numbers a stop */
  gc?: number[]
}

/** a frame at `o` (0–1) of the effect's run */
export interface MotionKeyframe extends MotionFrame {
  o: number
}

type FrameProp = keyof MotionFrame

/** each property at rest: what a missing first or last keyframe stands for */
const REST: Required<
  Omit<
    MotionFrame,
    | 'inset'
    | 'circle'
    | 'ellipse'
    | 'polygon'
    | 'shake'
    | 'plates'
    | 'spot'
    | 'pts'
    | 'skew'
    | 'wh'
    | 'fc'
    | 'sc'
    | 'gc'
  >
> & {
  inset: [number, number, number, number]
  circle: [number, number, number]
  ellipse: [number, number, number, number]
  polygon: number[]
  shake: [number, number]
  plates: [number, number]
  spot: [number, number, number, number]
  pts: number[]
  skew: [number, number]
  wh: [number, number]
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
  ellipse: [75, 75, 50, 50],
  round: 0,
  blur: 0,
  saturate: 1,
  contrast: 1,
  hue: 0,
  squash: 1,
  polygon: [0, 0, 100, 0, 100, 100, 0, 100],
  shake: [0, 0],
  lift: 0,
  plates: [0, 0],
  draw: 1,
  drawFrom: 0,
  mark: 1,
  fill: 1,
  boil: -1,
  sy: 1,
  bright: 1,
  gray: 0,
  sepia: 0,
  glow: 0,
  spot: [0, 50, 50, 0],
  mk: 1,
  // batch 2 (an outline has no rest of its own: effects give both ends)
  rx: 0,
  ry: 0,
  pz: 1600,
  sx: 1,
  pts: [],
  // batch 3
  carve: -1,
  skew: [0, 0],
  wh: [1, 1],
  // batch 4
  ph: 0,
  ax: 1,
  // the signature effects
  hard: 0,
  // the look of letters
  fs: 1,
  fw: 0,
  ul: 0,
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
  'ellipse',
  'round',
  'blur',
  'saturate',
  'contrast',
  'hue',
  'squash',
  'polygon',
  'shake',
  // batch 1, part 1
  'lift',
  'plates',
  'draw',
  'drawFrom',
  'mark',
  'fill',
  'boil',
  // batch 1, part 2
  'sy',
  'bright',
  'gray',
  'sepia',
  'glow',
  'spot',
  'mk',
  // batch 2
  'rx',
  'ry',
  'pz',
  'sx',
  'pts',
  // batch 3
  'carve',
  // the gallery effects
  'skew',
  'wh',
  // batch 4
  'ph',
  'ax',
  // the signature effects
  'hard',
  // the look of letters
  'fs',
  'fw',
  'ul',
  // colour keyframes
  'fc',
  'sc',
  'gc',
]

/** the properties a list of keyframes animates */
function propsOf(frames: readonly MotionFrame[]): FrameProp[] {
  return PROPS.filter((p) => frames.some((f) => f[p] !== undefined))
}

/**
 * The keyframes with explicit ends, as CSS reads keyframes that leave out `from` or `to`:
 * a property missing at 0 or 1 is at rest there.
 */
export function withEnds(frames: readonly MotionKeyframe[]): MotionKeyframe[] {
  const props = propsOf(frames)
  const sorted = [...frames].sort((a, b) => a.o - b.o)
  const ordered = [...sorted]
  const first = sorted[0]?.o === 0 ? { ...sorted.shift()! } : { o: 0 }
  const last = sorted.at(-1)?.o === 1 ? { ...sorted.pop()! } : { o: 1 }
  for (const p of props) {
    // a colour has no rest: the nearest keyframe naming it holds (custom-motion-extras.md 12.9)
    const own = (k: MotionKeyframe | undefined) => k?.[p]
    const at = (end: 'first' | 'last') =>
      p in REST
        ? REST[p as keyof typeof REST]
        : own((end === 'first' ? ordered : [...ordered].reverse()).find((f) => f[p] !== undefined))
    if (first[p] === undefined) (first as Record<string, unknown>)[p] = at('first')
    if (last[p] === undefined) (last as Record<string, unknown>)[p] = at('last')
  }
  return [first, ...sorted, last]
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k

/**
 * Each property of a keyframe list with the keyframes that set it, worked out once per
 * list: the sampler reads the same compiled keyframes every frame (compiled keyframes are
 * never changed in place).
 */
const TRACKS = new WeakMap<readonly MotionKeyframe[], [FrameProp, MotionKeyframe[]][]>()
function tracksOf(frames: readonly MotionKeyframe[]): [FrameProp, MotionKeyframe[]][] {
  let tracks = TRACKS.get(frames)
  if (!tracks) {
    tracks = propsOf(frames).map((p) => [p, frames.filter((f) => f[p] !== undefined)])
    TRACKS.set(frames, tracks)
  }
  return tracks
}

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
  for (const [prop, stops] of tracksOf(frames)) {
    // a colour has no rest: before the first keyframe that names it there is none
    // (a curve may go below 0, where the first keyframe holds)
    if (Math.max(0, q) < stops[0]!.o && !(prop in REST)) continue
    // the last stop at or before q (the first segment before it), by bisection
    let i = 0
    let hi = stops.length - 2
    while (i < hi) {
      const mid = (i + hi + 1) >> 1
      if (q >= stops[mid]!.o) i = mid
      else hi = mid - 1
    }
    const a = stops[i]!
    const b = stops[Math.min(i + 1, stops.length - 1)]!
    const span = b.o - a.o
    const k = span > 0 ? ease(Math.min(1, Math.max(0, (q - a.o) / span))) : 1
    const va = a[prop]!
    const vb = b[prop]!
    // lists of different lengths (a pixel dissolve's cells) cannot blend: they switch, as
    // CSS switches them, and the run ends on the last one
    ;(out as Record<string, unknown>)[prop] = Array.isArray(va)
      ? (va as number[]).length !== (vb as number[]).length
        ? [...((k < 1 ? va : vb) as number[])]
        : (va as number[]).map((v, j) => mix(v, (vb as number[])[j]!, k))
      : mix(va as number, vb as number, k)
  }
  return out
}

/** frame fields the browser draws through one CSS property (player.ts css) */
const CSS_GROUPS: FrameProp[][] = [
  ['x', 'y', 'xp', 'yp'],
  ['scale', 'squash', 'sy', 'sx'],
  ['rx', 'ry', 'pz'],
  ['draw', 'drawFrom'],
  [
    'bright',
    'gray',
    'sepia',
    'blur',
    'saturate',
    'contrast',
    'hue',
    'lift',
    'plates',
    'glow',
    'hard',
    'boil',
  ],
]

/**
 * Keyframes with explicit ends where each keyframe that sets one field of a CSS property
 * sets all of that property's fields the keyframes use, at the value the sampler has there
 * (`ease` per segment). The browser writes the whole property at every keyframe that sets
 * a part of it (the rest at rest), so without this a filter or a move set in parts plays
 * otherwise than the sampler says.
 */
export function filled(frames: MotionKeyframe[], ease: Ease): MotionKeyframe[] {
  const props = propsOf(frames)
  const groups = CSS_GROUPS.map((g) => g.filter((p) => props.includes(p))).filter(
    (g) => g.length > 1,
  )
  if (!groups.length) return frames
  return frames.map((f) => {
    const missing = groups.flatMap((g) =>
      g.some((p) => f[p] !== undefined) ? g.filter((p) => f[p] === undefined) : [],
    )
    if (!missing.length) return f
    const at = frameAt(frames, f.o, ease)
    const out = { ...f } as Record<string, unknown>
    for (const p of missing) out[p] = at[p]
    return out as unknown as MotionKeyframe
  })
}

/** the frame fields that draw a clip-path */
export const CLIPS = ['inset', 'circle', 'ellipse', 'polygon', 'round'] as const

/**
 * Frames on one element combined in the order their animations started: later ones replace
 * a property (as the browser composites animations), `add` frames add their move and
 * multiply their scale on top (the camera and scroll parallax). The clip is one CSS property
 * whatever its shape: a later inset, circle, ellipse or polygon replaces any earlier one (9.26).
 */
export function combine(frames: readonly { frame: MotionFrame; add?: boolean }[]): MotionFrame {
  const out: MotionFrame = {}
  for (const { frame, add } of frames) {
    if (CLIPS.some((p) => frame[p])) for (const p of CLIPS) delete out[p]
    for (const prop of propsOf([frame])) {
      const v = frame[prop]
      const was = out[prop]
      if (add && typeof v === 'number' && typeof was === 'number')
        (out as Record<string, number>)[prop] = prop === 'scale' ? was * v : was + v
      else (out as Record<string, unknown>)[prop] = v
    }
  }
  return out
}

/** a frame that leaves the element as it is */
export function isRest(frame: MotionFrame, tolerance = 1e-6): boolean {
  return propsOf([frame]).every((p) => {
    const v = frame[p]!
    // a clip polygon is at rest when it holds the whole box
    if (p === 'polygon') {
      const xs = (v as number[]).filter((_, i) => i % 2 === 0)
      const ys = (v as number[]).filter((_, i) => i % 2 === 1)
      return (
        Math.min(...xs) <= tolerance &&
        Math.max(...xs) >= 100 - tolerance &&
        Math.min(...ys) <= tolerance &&
        Math.max(...ys) >= 100 - tolerance
      )
    }
    // a colour is never the element at rest (it has no rest of its own)
    if (!(p in REST)) return false
    const r = REST[p as keyof typeof REST]
    return Array.isArray(v)
      ? v.every((n, i) => Math.abs(n - (r as number[])[i]!) <= tolerance)
      : Math.abs((v as number) - (r as number)) <= tolerance
  })
}
