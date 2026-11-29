// SPDX-License-Identifier: Apache-2.0
// The driver t, a float stop position (docs/spec/fly-through.md, 2.1): in Slides the slide
// index plus the move's eased progress, on a website the scroll over the sections.
import { easing } from '../animation/easing'
import type { Track } from './track'

export interface DriveOptions {
  /** prefers-reduced-motion: a cut */
  reduced?: boolean
}

/** a jump of several stops (11.1) lasts at most this many times the arriving stop's duration… */
export const JUMP_STRETCH = 1.6
/** …and never longer than this, ms */
export const JUMP_MAX = 2500

/** the kinds whose jumps go straight to the arriving stop; the others pass the stops between */
const DIRECT_JUMP = new Set(['model', 'space', 'fixed'])
/** the kinds whose jumps play the moves on the way as one run, each keeping its share */
const RUN_JUMP = new Set(['strip', 'road'])

/** how a kind jumps (docs/spec/fly-through.md, 11.1) */
export const jumpWay = (kind: string): 'direct' | 'sequence' =>
  DIRECT_JUMP.has(kind) ? 'direct' : 'sequence'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const last = (track: Track) => Math.max(0, track.stops.length - 1)

/** the stop whose move plays between stops `from` and `to` (the later one: its arriving move) */
const moveStop = (track: Track, from: number, to: number) =>
  track.stops[clamp(Math.max(from, to), 0, last(track))]

/** a strip's or a road's run: the durations of the moves on the way, from the lower stop */
const runMoves = (track: Track, from: number, to: number): number[] | null => {
  if (!RUN_JUMP.has(track.timing ?? track.kind) || Math.abs(to - from) < 2) return null
  const lo = clamp(Math.min(from, to), 0, last(track))
  const hi = clamp(Math.max(from, to), 0, last(track))
  return track.stops.slice(lo + 1, hi + 1).map((s) => s.duration)
}

/** ms of the move from stop `from` to stop `to` */
export function moveDuration(
  track: Track,
  from: number,
  to: number,
  opts: DriveOptions = {},
): number {
  const stop = moveStop(track, from, to)
  if (opts.reduced || !stop || from === to) return 0
  if (Math.abs(to - from) <= 1) return stop.duration
  const run = runMoves(track, from, to)
  if (run)
    return Math.min(
      JUMP_MAX,
      run.reduce((sum, d) => sum + d, 0),
    )
  return Math.min(JUMP_MAX, stop.duration * JUMP_STRETCH)
}

/** the eased t of the move from `from` to `to`, `elapsed` ms after it started */
export function moveT(
  track: Track,
  from: number,
  to: number,
  elapsed: number,
  opts: DriveOptions = {},
): number {
  const duration = moveDuration(track, from, to, opts)
  if (duration <= 0) return to
  const p = clamp(elapsed / duration, 0, 1)
  if (p >= 1) return to
  // going back plays the arriving move backwards: the same curve, time reversed
  const ease = easing(moveStop(track, from, to)!.ease)
  const q = to > from ? ease(p) : ease(1 - p)
  const lo = Math.min(from, to)
  const run = runMoves(track, from, to)
  if (!run) return lo + Math.abs(to - from) * q
  // the run's progress spent over the moves on the way in proportion to their durations
  const total = run.reduce((sum, d) => sum + d, 0)
  let left = q * total
  for (const [k, d] of run.entries()) {
    if (left <= d || k === run.length - 1) return lo + k + (d > 0 ? Math.min(1, left / d) : 1)
    left -= d
  }
  return lo + run.length
}

/**
 * t for a website's scroll: `tops[i]` is the scroll at which section i's top reaches the
 * viewport's top; the camera rests at stop i until `ends[i]` (a road's tall section, 2.5;
 * absent: its top), and from there to the next top the arriving stop's ease shapes the progress
 */
export function scrollT(
  track: Track,
  scroll: number,
  tops: readonly number[],
  ends: readonly number[] = tops,
): number {
  const n = Math.min(tops.length, track.stops.length)
  if (n === 0 || scroll <= tops[0]!) return 0
  for (let i = 0; i < n - 1; i++) {
    const a = ends[i] ?? tops[i]!
    const b = tops[i + 1]!
    if (scroll < b) {
      const p = b > a ? (scroll - a) / (b - a) : 1
      return i + easing(track.stops[i + 1]!.ease)(clamp(p, 0, 1))
    }
  }
  return n - 1
}

/** the camera's world position at t: interpolated linearly between the stops' positions */
export function worldAt(track: Track, t: number): number {
  const stops = track.stops
  if (stops.length === 0) return 0
  const c = clamp(t, 0, last(track))
  const i = Math.floor(c)
  const a = stops[i]!.at
  const b = stops[Math.min(i + 1, stops.length - 1)]!.at
  return a + (b - a) * (c - i)
}
