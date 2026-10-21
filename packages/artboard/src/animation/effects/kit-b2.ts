// SPDX-License-Identifier: Apache-2.0
// Helpers the batch-2 effects share (docs/spec/motion.md, 9.10): baked and periodic
// keyframes, a clockwise sweep polygon, colours from a parameter.
import { easing } from '../easing'
import type { MotionFrame, MotionKeyframe } from '../frame'

const round = (n: number, d = 100) => Math.round(n * d) / d

/** `n` + 1 keyframes of `at` at evenly spaced moments, eased by `ease` (play them linearly) */
export function baked(n: number, ease: string, at: (q: number) => MotionFrame): MotionKeyframe[] {
  const e = easing(ease)
  return Array.from({ length: n + 1 }, (_, i) => ({ o: round(i / n, 1e4), ...at(e(i / n)) }))
}

/** one period of `at` (u from 0 to 1) in `n` + 1 keyframes, starting at `phase` */
export function periodic(
  n: number,
  phase: number,
  at: (u: number) => MotionFrame,
): MotionKeyframe[] {
  return Array.from({ length: n + 1 }, (_, i) => ({
    o: round(i / n, 1e4),
    ...at((i / n + phase) % 1),
  }))
}

/**
 * A clip polygon (x y pairs in %) uncovering the box clockwise from 12 o'clock about its
 * centre, `q` (0–1) of the way round: the centre and `arc` points on a circle past the
 * corners.
 */
export function sweep(q: number, arc = 13): number[] {
  const out = [50, 50]
  for (let i = 0; i < arc; i++) {
    const a = ((-90 + (360 * q * i) / (arc - 1)) * Math.PI) / 180
    out.push(round(50 + 75 * Math.cos(a)), round(50 + 75 * Math.sin(a)))
  }
  return out
}

/** the sweep as keyframes (one per 30°), to play with the effect's easing over the whole run */
export const sweepFrames = (): MotionKeyframe[] =>
  Array.from({ length: 13 }, (_, i) => ({ o: round(i / 12, 1e4), polygon: sweep(i / 12) }))

/** colours from a parameter: hex colours only (they go into CSS), else the defaults */
export function colorsOf(param: unknown, defaults: string[]): string[] {
  const list = String(param ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter((c) => /^#[0-9a-f]{3,8}$/i.test(c))
  return list.length ? list : defaults
}

export { round }
