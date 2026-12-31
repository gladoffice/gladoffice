// SPDX-License-Identifier: Apache-2.0
// Custom motion (docs/spec/video.md, 5, Keyframes effect): plays a list of keyframes kept in
// `params.kf` as JSON. Each keyframe is a moment (`offset`, 0–1 of the run) with a move in
// page px, a scale, a turn in degrees, an opacity factor, a blur in px, a shear in degrees
// and a clip (`inset`, % of the box per side, or the clip shapes of
// docs/spec/motion/masks-blend.md 10.3); `ease` eases the segment that starts at it
// (as a CSS keyframe's timing function). A property a keyframe leaves out is interpolated
// between the keyframes that name it, and is at rest before the first and after the last
// of them only where no keyframe names it at the run's ends (a clip shape holds instead).
// Colours (`fillColor`, `strokeColor`, `stopColors`) mix in OKLab and hold as the clip
// shapes do (docs/spec/motion/custom-motion-extras.md, 12.9).
import { CLIP_KINDS, POLYGON_POINTS, ROUND_MAX } from '../../template-rules/composite-rules.mjs'
import { easing, isEasingId } from '../easing'
import type { MotionFrame } from '../frame'
import type { EffectContext, MotionEffect } from '../registry'
import { additive, noiseAt, pivotOf, pivoted } from './keyframes-extras'
import { COLOUR_FIELDS, isHexColour, labs, rgbs, stopList } from './keyframes-colour'
import { r3 } from './units'

export interface Keyframe {
  offset: number
  x?: number
  y?: number
  scale?: number
  rotate?: number
  opacity?: number
  /** px, 0–200 */
  blur?: number
  /** degrees, −89–89 */
  skewX?: number
  skewY?: number
  /** a turn about the x or y axis in perspective, degrees (custom-motion-extras.md 12.5) */
  rx?: number
  ry?: number
  /** the depth in px `rx` and `ry` turn in: the frame's `pz` (custom-motion-extras.md 12.5) */
  perspective?: number
  /** a factor on the width or the height alone (custom-motion-extras.md 12.5) */
  sx?: number
  sy?: number
  /** a clip: top, right, bottom, left in % of the box, each 0–100 */
  inset?: [number, number, number, number]
  /** the element's own grade, CSS brightness() and saturate(), 0–4 (motion/film-post.md, 11.4) */
  brightness?: number
  saturate?: number
  /** the inset's corner radius, px 0–10000 (masks-blend.md 10.3) */
  round?: number
  /** clip shapes, as an element's clipShape: [r, cx, cy], [rx, ry, cx, cy], x y pairs (%) */
  circle?: [number, number, number]
  ellipse?: [number, number, number, number]
  polygon?: number[]
  /** colours, hex (custom-motion-extras.md 12.9): a fill or text colour, an outline or line, */
  fillColor?: string
  strokeColor?: string
  /** one colour per stop of the element's own gradient fill, in their order along it */
  stopColors?: string[]
  /** an easing id (easing.ts) or a CSS easing (`cubic-bezier(…)`, `steps(n)`); absent: linear */
  ease?: string
}

/** at most this many keyframes are kept */
export const MAX_KEYFRAMES = 64

/**
 * the longest `params.kf` a file keeps (docs/spec/video.md, 5, Length): 64 keyframes with
 * every property at its longest JSON form and a 16-point polygon take about 77 000 characters
 */
export const KF_MAX_LENGTH = 131072

/** the numeric fields a keyframe may name (the keyframes guide lists them from here) */
export const KEYFRAME_PROPS = [
  'x',
  'y',
  'scale',
  'rotate',
  'opacity',
  'blur',
  'skewX',
  'skewY',
  'rx',
  'ry',
  'perspective',
  'sx',
  'sy',
  'brightness',
  'saturate',
] as const
const PROPS = KEYFRAME_PROPS
export type KeyframeProp = (typeof KEYFRAME_PROPS)[number]
type Prop = KeyframeProp
/** each field's range: a value outside it is clamped */
export const KEYFRAME_LIMITS: Record<Prop, [number, number]> = {
  x: [-100000, 100000],
  y: [-100000, 100000],
  scale: [0, 100],
  rotate: [-36000, 36000],
  opacity: [0, 1],
  blur: [0, 200],
  skewX: [-89, 89],
  skewY: [-89, 89],
  rx: [-3600, 3600],
  ry: [-3600, 3600],
  perspective: [200, 20000],
  sx: [0, 100],
  sy: [0, 100],
  brightness: [0, 4],
  saturate: [0, 4],
}
/** each field at rest: the element as it is */
export const KEYFRAME_REST: Record<Prop, number> = {
  x: 0,
  y: 0,
  scale: 1,
  rotate: 0,
  opacity: 1,
  blur: 0,
  skewX: 0,
  skewY: 0,
  rx: 0,
  ry: 0,
  perspective: 1600,
  sx: 1,
  sy: 1,
  brightness: 1,
  saturate: 1,
}
/** each side of the clip, and the clip at rest */
const INSET: [number, number] = [0, 100]
const INSET_REST: Keyframe['inset'] = [0, 0, 0, 0]
/** each clip shape's numbers, in order (composite-rules.mjs), clamped as other values */
const SIZE: [number, number] = [0, 200]
const AT: [number, number] = [-100, 200]
const SHAPES = { circle: [SIZE, AT, AT], ellipse: [SIZE, SIZE, AT, AT] } as const
type ClipKind = (typeof CLIP_KINDS)[number]
/** the clips' ranges (%): an inset's side, a radius, a centre (the keyframes guide's) */
export const KEYFRAME_CLIP_RANGES = { inset: INSET, size: SIZE, centre: AT } as const

/** a list of `n` finite numbers (n absent: pairs within the polygon's point count), or null */
function numbers(v: unknown, n?: number): number[] | null {
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) return null
  const [lo, hi] = POLYGON_POINTS
  const fits =
    n !== undefined
      ? v.length === n
      : v.length % 2 === 0 && v.length >= lo * 2 && v.length <= hi * 2
  return fits ? (v as number[]) : null
}

/**
 * A keyframe's clip shape from raw fields, clamped: none when malformed, of another kind than
 * the list's (`kind`), or a polygon of another size than the list's first
 */
function cleanClip(
  k: Record<string, unknown>,
  kf: Keyframe,
  list: { kind?: ClipKind; points?: number },
) {
  const at =
    CLIP_KINDS.find((c) => k[c] !== undefined) ?? (k.round !== undefined ? 'inset' : undefined)
  if (!at || (list.kind && list.kind !== at)) return
  if (at === 'circle' || at === 'ellipse') {
    const ranges = SHAPES[at]
    const v = numbers(k[at], ranges.length)
    if (v) kf[at] = v.map((n, i) => clamp(n, ranges[i]!)) as never
  } else if (at === 'polygon') {
    const v = numbers(k.polygon)
    if (v && (list.points === undefined || v.length === list.points)) {
      kf.polygon = v.map((n) => clamp(n, AT))
      list.points = v.length
    }
  } else {
    const inset = numbers(k.inset, 4)
    if (inset) kf.inset = inset.map((n) => clamp(n, INSET)) as Keyframe['inset']
    if (typeof k.round === 'number' && Number.isFinite(k.round))
      kf.round = clamp(k.round, [0, ROUND_MAX])
  }
  if (CLIP_KINDS.some((c) => kf[c] !== undefined) || kf.round !== undefined) list.kind = at
}

const clamp = (n: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, n))
const CSS_EASE =
  /^(cubic-bezier\(\s*-?[\d.]+(\s*,\s*-?[\d.]+){3}\s*\)|steps\(\d{1,3}(\s*,\s*(start|end|jump-start|jump-end))?\)|ease|ease-in|ease-out|ease-in-out|linear)$/

/** whether a keyframe's `ease` is one the effect plays */
const validEase = (e: unknown): e is string =>
  typeof e === 'string' && e.length < 80 && (isEasingId(e) || CSS_EASE.test(e))

/**
 * Keyframes from anything (a file's or a model's JSON): offsets clamped to 0–1 and sorted,
 * numbers finite and within their limits, unknown easings dropped, at most 64 kept; one clip
 * kind a list, its polygons of one size (masks-blend.md 10.3).
 */
export function cleanKeyframes(raw: unknown): Keyframe[] {
  if (!Array.isArray(raw)) return []
  const out: Keyframe[] = []
  const clip: { kind?: ClipKind; points?: number; stops?: number } = {}
  for (const item of raw.slice(0, MAX_KEYFRAMES)) {
    if (!item || typeof item !== 'object') continue
    const k = item as Record<string, unknown>
    const offset = Number(k.offset)
    if (!Number.isFinite(offset)) continue
    const kf: Keyframe = { offset: clamp(offset, [0, 1]) }
    for (const p of PROPS) {
      const v = k[p]
      if (typeof v === 'number' && Number.isFinite(v)) kf[p] = clamp(v, KEYFRAME_LIMITS[p])
    }
    cleanClip(k, kf, clip)
    if (isHexColour(k.fillColor)) kf.fillColor = k.fillColor
    if (isHexColour(k.strokeColor)) kf.strokeColor = k.strokeColor
    // every list of stops of one length: the first one's
    const stops = stopList(k.stopColors, clip.stops)
    if (stops) {
      kf.stopColors = [...stops]
      clip.stops = stops.length
    }
    if (validEase(k.ease)) kf.ease = k.ease
    out.push(kf)
  }
  // stable: keyframes at the same offset keep their order (the later one wins from there)
  return out
    .map((k, i) => [k, i] as const)
    .sort((a, b) => a[0].offset - b[0].offset || a[1] - b[1])
    .map(([k]) => k)
}

/** `params.kf` read: JSON text or an array; anything malformed is no keyframes */
export function parseKeyframes(kf: unknown): Keyframe[] {
  if (typeof kf !== 'string') return cleanKeyframes(kf)
  try {
    return cleanKeyframes(JSON.parse(kf))
  } catch {
    return []
  }
}

/** keyframes as `params.kf` keeps them (cleaned) */
export const keyframesParam = (list: readonly Keyframe[]): string =>
  JSON.stringify(cleanKeyframes(list))

/** parsed `params.kf`, by its text: the sampler asks for the same list every frame */
const PARSED = new Map<string, Keyframe[]>()
function cached(kf: unknown): Keyframe[] {
  if (typeof kf !== 'string') return parseKeyframes(kf)
  let list = PARSED.get(kf)
  if (!list) {
    if (PARSED.size > 256) PARSED.clear()
    PARSED.set(kf, (list = parseKeyframes(kf)))
  }
  return list
}

type Held = 'circle' | 'ellipse' | 'polygon' | 'round'
type Colour = keyof typeof COLOUR_FIELDS
/** a list's colours in OKLab (four numbers a colour), by list: mixed as numbers */
const LABS = new WeakMap<readonly Keyframe[], Record<Colour, number[] | undefined>[]>()
function labList(list: readonly Keyframe[]) {
  let out = LABS.get(list)
  if (!out) {
    out = list.map((k) => ({
      offset: k.offset,
      ease: k.ease,
      fillColor: k.fillColor ? labs(k.fillColor) : undefined,
      strokeColor: k.strokeColor ? labs(k.strokeColor) : undefined,
      stopColors: k.stopColors ? labs(k.stopColors) : undefined,
    }))
    LABS.set(list, out)
  }
  return out as unknown as Keyframe[]
}

/**
 * one property of the keyframes at progress `p` (a number, or a clip's numbers); `rest`
 * null: the nearest keyframe holds at the ends (the clip shapes)
 */
function valueAt<P extends Prop | 'inset' | Held | Colour>(
  list: readonly Keyframe[],
  prop: P,
  rest: NonNullable<Keyframe[P]> | null,
  p: number,
): NonNullable<Keyframe[P]> | undefined {
  type V = NonNullable<Keyframe[P]>
  let before: Keyframe | undefined
  let after: Keyframe | undefined
  let any = false
  for (const k of list) {
    if (k[prop] === undefined) continue
    any = true
    if (k.offset <= p) before = k
    else if (!after) after = k
  }
  if (!any) return undefined
  // CSS: a property missing at 0 % or 100 % is the element's own value there
  if (rest === null && (!before || !after)) return (before ?? after)![prop] as V
  const from = before ? { offset: before.offset, v: before[prop] as V } : { offset: 0, v: rest! }
  const to = after
    ? { offset: after.offset, v: after[prop] as V }
    : from.offset >= 1
      ? undefined
      : { offset: 1, v: rest! }
  if (!to) return from.v
  const span = to.offset - from.offset
  if (span <= 0) return to.v
  // the segment eases by the keyframe it starts at
  const q = easing(before?.ease)((p - from.offset) / span)
  const mix = (a: number, b: number) => a + (b - a) * q
  return (
    typeof from.v === 'number'
      ? mix(from.v, to.v as number)
      : (from.v as number[]).map((a, i) => mix(a, (to.v as number[])[i]!))
  ) as V
}

/** the frame of `list` at progress `p` (0–1) */
export function keyframesAt(list: readonly Keyframe[], p: number): MotionFrame {
  const out: MotionFrame = {}
  const q = Math.min(1, Math.max(0, p))
  const at: Partial<Record<Prop, number>> = {}
  for (const prop of PROPS) {
    const v = valueAt(list, prop, KEYFRAME_REST[prop], q)
    if (v !== undefined) at[prop] = r3(v)
  }
  const { skewX, skewY, brightness, perspective, ...rest } = at
  Object.assign(out, rest)
  // the frame's name for the depth a turn is drawn in (custom-motion-extras.md 12.5)
  if (perspective !== undefined) out.pz = perspective
  // the sampler's name for brightness
  if (brightness !== undefined) out.bright = brightness
  if (skewX !== undefined || skewY !== undefined) out.skew = [skewX ?? 0, skewY ?? 0]
  const inset = valueAt(list, 'inset', INSET_REST!, q)
  if (inset) out.inset = inset.map(r3) as [number, number, number, number]
  for (const shape of ['circle', 'ellipse', 'polygon'] as const) {
    const v = valueAt(list, shape, null, q)
    if (v) out[shape] = v.map(r3) as never
  }
  const round = valueAt(list, 'round', null, q)
  if (round !== undefined) {
    out.round = r3(round)
    out.inset ??= [0, 0, 0, 0]
  }
  if (list.some((k) => k.fillColor || k.strokeColor || k.stopColors)) {
    const lab = labList(list)
    for (const [field, frame] of Object.entries(COLOUR_FIELDS) as [Colour, 'fc' | 'sc' | 'gc'][]) {
      const v = valueAt(lab, field, null, q) as unknown as number[] | undefined
      if (v) out[frame] = rgbs(v)
    }
  }
  return out
}

/**
 * the step's frame at `p`: its keyframes, its noise on top, moved so its pivot stays put,
 * only what it can add when it is additive (docs/spec/motion/custom-motion-extras.md, 12)
 */
function frameOf(p: number, ctx: EffectContext): MotionFrame {
  const f = keyframesAt(cached(ctx.params.kf), p)
  const noise = noiseAt(p, ctx)
  if (noise) {
    f.x = r3((f.x ?? 0) + noise.x)
    f.y = r3((f.y ?? 0) + noise.y)
    f.rotate = r3((f.rotate ?? 0) + noise.rotate)
  }
  const pivot = pivotOf(ctx.params.origin)
  const out = pivot ? pivoted(f, pivot, ctx.box) : f
  return ctx.params.add === true ? additive(out) : out
}

export const keyframes: MotionEffect = {
  id: 'keyframes',
  kind: 'emphasis',
  duration: 1000,
  // each segment eases by its own keyframe; the run itself is linear
  easing: 'linear',
  params: { kf: '[]' },
  sample: frameOf,
  // `params.add`: its move adds to the element's other steps (custom-motion-extras.md 12.3)
  adds: ({ params }) => params.add === true,
  // its last frame stays, as a CSS animation's with fill-mode both
  holds: true,
  reduced: 'final',
  // no preset turns, scales and moves by a list: a motion path without one is PowerPoint's
  // default, a slide to the right
  pptx: null,
  video: 'exact',
}
