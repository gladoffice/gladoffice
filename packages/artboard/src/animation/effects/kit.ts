// SPDX-License-Identifier: Apache-2.0
// Shared helpers of the batch 1 effects (docs/spec/motion.md, 9.9): parameters, segment
// keyframes, clip polygons and seeded characters. Not an effect itself.
import { cssEasing, easing, STEPPED_FPS } from '../easing'
import { frameAt, withEnds, type MotionKeyframe } from '../frame'
import { mulberry32 } from '../random'
import type { EffectContext, PptxMapping } from '../registry'
import type { SegmentPlan } from '../pieces'
import { animatedSegments } from '../segment'

/** a numeric parameter, else its default */
export const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v)
    ? v
    : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))
      ? Number(v)
      : fallback

export type Side = 'left' | 'right' | 'top' | 'bottom'
const SIDES = new Set(['left', 'right', 'top', 'bottom'])
/** a side parameter, else `fallback` */
export const sideOf = (v: unknown, fallback: Side = 'left'): Side =>
  SIDES.has(String(v)) ? (v as Side) : fallback

/** a wipe-like PowerPoint fallback from a side (the notice lists it) */
export const wipeFrom = (side?: Side): PptxMapping =>
  side ? { effect: 'wipe', direction: side, lossy: true } : { effect: 'wipe', lossy: true }

/** a lossy PowerPoint fallback */
export const lossy = (effect: string, direction?: Side): PptxMapping =>
  direction ? { effect, direction, lossy: true } : { effect, lossy: true }

/**
 * A text effect's segments: the keyframes of each with the CSS easing that plays them (the
 * step's own, else `base`), `st` ms apart, each running at least `m` of the step. A spring
 * or another easing CSS has no curve for is sampled (30 frames, linear between).
 */
export function easedSegments(
  ctx: EffectContext,
  kf: MotionKeyframe[],
  base: string,
  { n, st, m }: { n?: number; st: number; m: number },
): Pick<SegmentPlan, 'kf' | 'e' | 'st' | 'd' | 'm'> {
  const ends = withEnds(kf)
  const spec = ctx.easing ?? base
  if (spec === 'on-twos' || spec === 'on-threes') {
    // a segment holds each frame of the stop-motion rate over the effect's own easing, so its
    // run is whole frames and is known here; lines are counted at play time: two, or as many
    // as the text's own breaks give
    const D = Math.max(1, ctx.duration)
    const lines = Math.max(2, (ctx.text ?? '').split('\n').length)
    const frame = 1000 / STEPPED_FPS[spec]
    const run = Math.max(D * m, D - st * ((n ?? lines) - 1))
    const held = Math.max(1, Math.floor(run / frame + 1e-9))
    const ease = easing(base)
    return {
      kf: Array.from({ length: held + 1 }, (_, i) => ({
        o: i / held,
        ...frameAt(ends, i / held, ease),
      })),
      e: 'steps(1,end)',
      d: held * frame,
      st,
    }
  }
  const css = cssEasing(spec)
  if (css) return { kf: ends, e: css, st, m }
  const ease = easing(spec)
  return {
    kf: Array.from({ length: 31 }, (_, i) => ({ o: i / 30, ...frameAt(ends, i / 30, ease) })),
    e: 'linear',
    st,
    m,
  }
}

/**
 * The text parameters of text rise, text focus and text pop (docs/spec/motion.md, 9.35),
 * each else the effect's own default: ms between segments (0–500), how far a segment
 * travels in % of its height (0–300), px of blur it starts with (0–40).
 */
export function textParams(
  ctx: EffectContext,
  defaults: { stagger: number; distance: number; blur: number },
): { stagger: number; distance: number; blur: number } {
  const p = ctx.params
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v))
  return {
    stagger: clamp(num(p.stagger, defaults.stagger), 500),
    distance: clamp(num(p.distance, defaults.distance), 300),
    blur: clamp(num(p.blur, defaults.blur), 40),
  }
}

/** how many segments a text effect plays (lines are counted at play time) */
export const segmentCount = (ctx: EffectContext, by: string): number | undefined =>
  by === 'line' ? undefined : animatedSegments(ctx.text ?? '', by).length

/** text that reads right to left (its first segment is the rightmost) */
export const rtl = (text = '') => /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(text)

const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&'
const DIGITS = '0123456789'

/**
 * `count` seeded characters to scramble a grapheme with (docs/spec/motion.md, 2.3): digits
 * for a digit, Latin letters and signs for Latin text, else the text's own characters.
 */
export function scramble(final: string, text: string, count: number, seed: number): string[] {
  const rand = mulberry32(seed)
  // whole graphemes: an emoji's skin tone or a flag's letters never show alone
  const own = Array.from(new Set(animatedSegments(text, 'grapheme').map((g) => g.s)))
  const pool = /^[0-9]$/.test(final)
    ? Array.from(DIGITS)
    : /^[\p{Script=Latin}0-9\p{P}\p{S}]$/u.test(final) || !own.length
      ? Array.from(LATIN)
      : own
  return Array.from({ length: count }, () => pool[Math.floor(rand() * pool.length)]!)
}

/**
 * A polygon in sweep space (`a` along the sweep from `from`, `c` across it, both 0–1) as
 * x, y pairs in % of the box.
 */
export function sweepPolygon(points: [number, number][], from: Side): number[] {
  const r = (n: number) => Math.round(n * 1e5) / 1e3
  return points.flatMap(([a, c]) =>
    from === 'left'
      ? [r(a), r(c)]
      : from === 'right'
        ? [r(1 - a), r(c)]
        : from === 'top'
          ? [r(c), r(a)]
          : [r(c), r(1 - a)],
  )
}

/** the box's length along a sweep from `from`, and across it */
export const sweepSize = (box: { width: number; height: number }, from: Side) =>
  from === 'left' || from === 'right'
    ? { along: Math.max(1, box.width), across: Math.max(1, box.height) }
    : { along: Math.max(1, box.height), across: Math.max(1, box.width) }

/**
 * Bands opening one after another, as one polygon in % of the box (the rectangles are
 * joined along an edge, which adds no area). Horizontal slats open downwards from their top
 * edge; vertical columns rise from the bottom. `open(i)` is band i's share open, 0–1.
 */
export function slatPolygon(n: number, horizontal: boolean, open: (i: number) => number): number[] {
  const r = (v: number) => Math.round(v * 1e5) / 1e3
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const a = i / n
    const b = (i + 1) / n
    const k = Math.min(1, Math.max(0, open(i)))
    if (horizontal) out.push(0, r(a), 100, r(a), 100, r(a + k / n), 0, r(a + k / n))
    else out.push(r(a), 100, r(a), r(1 - k), r(b), r(1 - k), r(b), 100)
  }
  return out
}

/** x, y pairs in % as a CSS polygon() */
export function polygonCss(flat: number[]): string {
  const pts: string[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) pts.push(`${flat[i]}% ${flat[i + 1]}%`)
  return `polygon(${pts.join(',')})`
}
