// SPDX-License-Identifier: Apache-2.0
// Custom motion (docs/spec/video.md, 5, Keyframes effect): plays a list of keyframes kept in
// `params.kf` as JSON. Each keyframe is a moment (`offset`, 0–1 of the run) with a move in
// page px, a scale, a turn in degrees, an opacity factor, a blur in px, a shear in degrees
// and a clip (`inset`, % of the box per side); `ease` eases the segment that starts at it
// (as a CSS keyframe's timing function). A property a keyframe leaves out is interpolated
// between the keyframes that name it, and is at rest before the first and after the last
// of them only where no keyframe names it at the run's ends.
import { easing, isEasingId } from '../easing'
import type { MotionFrame } from '../frame'
import type { MotionEffect } from '../registry'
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
  /** a clip: top, right, bottom, left in % of the box, each 0–100 */
  inset?: [number, number, number, number]
  /** the element's own grade, CSS brightness() and saturate(), 0–4 (motion/film-post.md, 10.4) */
  brightness?: number
  saturate?: number
  /** an easing id (easing.ts) or a CSS easing (`cubic-bezier(…)`, `steps(n)`); absent: linear */
  ease?: string
}

/** at most this many keyframes are kept */
export const MAX_KEYFRAMES = 64

/**
 * the longest `params.kf` a file keeps (docs/spec/video.md, 5, Length): 64 keyframes with
 * every property at its longest JSON form take about 33 000 characters
 */
export const KF_MAX_LENGTH = 49152

const PROPS = [
  'x',
  'y',
  'scale',
  'rotate',
  'opacity',
  'blur',
  'skewX',
  'skewY',
  'brightness',
  'saturate',
] as const
type Prop = (typeof PROPS)[number]
const LIMITS: Record<Prop, [number, number]> = {
  x: [-100000, 100000],
  y: [-100000, 100000],
  scale: [0, 100],
  rotate: [-36000, 36000],
  opacity: [0, 1],
  blur: [0, 200],
  skewX: [-89, 89],
  skewY: [-89, 89],
  brightness: [0, 4],
  saturate: [0, 4],
}
const REST: Record<Prop, number> = {
  x: 0,
  y: 0,
  scale: 1,
  rotate: 0,
  opacity: 1,
  blur: 0,
  skewX: 0,
  skewY: 0,
  brightness: 1,
  saturate: 1,
}
/** each side of the clip, and the clip at rest */
const INSET: [number, number] = [0, 100]
const INSET_REST: Keyframe['inset'] = [0, 0, 0, 0]

const clamp = (n: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, n))
const CSS_EASE =
  /^(cubic-bezier\(\s*-?[\d.]+(\s*,\s*-?[\d.]+){3}\s*\)|steps\(\d{1,3}(\s*,\s*(start|end|jump-start|jump-end))?\)|ease|ease-in|ease-out|ease-in-out|linear)$/

/** whether a keyframe's `ease` is one the effect plays */
const validEase = (e: unknown): e is string =>
  typeof e === 'string' && e.length < 80 && (isEasingId(e) || CSS_EASE.test(e))

/**
 * Keyframes from anything (a file's or a model's JSON): offsets clamped to 0–1 and sorted,
 * numbers finite and within their limits, unknown easings dropped, at most 64 kept.
 */
export function cleanKeyframes(raw: unknown): Keyframe[] {
  if (!Array.isArray(raw)) return []
  const out: Keyframe[] = []
  for (const item of raw.slice(0, MAX_KEYFRAMES)) {
    if (!item || typeof item !== 'object') continue
    const k = item as Record<string, unknown>
    const offset = Number(k.offset)
    if (!Number.isFinite(offset)) continue
    const kf: Keyframe = { offset: clamp(offset, [0, 1]) }
    for (const p of PROPS) {
      const v = k[p]
      if (typeof v === 'number' && Number.isFinite(v)) kf[p] = clamp(v, LIMITS[p])
    }
    const inset = k.inset
    if (
      Array.isArray(inset) &&
      inset.length === 4 &&
      inset.every((n) => typeof n === 'number' && Number.isFinite(n))
    )
      kf.inset = inset.map((n: number) => clamp(n, INSET)) as Keyframe['inset']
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

/** one property of the keyframes at progress `p` (a number, or the clip's four sides) */
function valueAt<P extends Prop | 'inset'>(
  list: readonly Keyframe[],
  prop: P,
  rest: NonNullable<Keyframe[P]>,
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
  const from = before ? { offset: before.offset, v: before[prop] as V } : { offset: 0, v: rest }
  const to = after
    ? { offset: after.offset, v: after[prop] as V }
    : from.offset >= 1
      ? undefined
      : { offset: 1, v: rest }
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
    const v = valueAt(list, prop, REST[prop], q)
    if (v !== undefined) at[prop] = r3(v)
  }
  const { skewX, skewY, brightness, ...rest } = at
  Object.assign(out, rest)
  // the sampler's name for brightness
  if (brightness !== undefined) out.bright = brightness
  if (skewX !== undefined || skewY !== undefined) out.skew = [skewX ?? 0, skewY ?? 0]
  const inset = valueAt(list, 'inset', INSET_REST!, q)
  if (inset) out.inset = inset.map(r3) as [number, number, number, number]
  return out
}

export const keyframes: MotionEffect = {
  id: 'keyframes',
  kind: 'emphasis',
  duration: 1000,
  // each segment eases by its own keyframe; the run itself is linear
  easing: 'linear',
  params: { kf: '[]' },
  sample: (p, { params }) => keyframesAt(cached(params.kf), p),
  // its last frame stays, as a CSS animation's with fill-mode both
  holds: true,
  reduced: 'final',
  pptx: { effect: 'motionPath', lossy: true },
  video: 'exact',
}
