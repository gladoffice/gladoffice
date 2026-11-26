// SPDX-License-Identifier: Apache-2.0
// The driver t, a float stop position (docs/spec/slides-stage.md, 2.1): in Slides the slide
// index plus the move's eased progress, on a website the scroll over the sections.
import { easing } from '../animation/easing'
import type { Track } from './track'

export interface DriveOptions {
  /** prefers-reduced-motion: a cut */
  reduced?: boolean
}

/** a jump of several stops lasts at most this many times the arriving stop's duration */
export const JUMP_STRETCH = 1.6

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const last = (track: Track) => Math.max(0, track.stops.length - 1)

/** the stop whose move plays between stops `from` and `to` (the later one: its arriving move) */
const moveStop = (track: Track, from: number, to: number) =>
  track.stops[clamp(Math.max(from, to), 0, last(track))]

/** ms of the move from stop `from` to stop `to` */
export function moveDuration(
  track: Track,
  from: number,
  to: number,
  opts: DriveOptions = {},
): number {
  const stop = moveStop(track, from, to)
  if (opts.reduced || !stop || from === to) return 0
  return Math.abs(to - from) > 1 ? stop.duration * JUMP_STRETCH : stop.duration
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
  return to > from ? from + (to - from) * ease(p) : to + (from - to) * ease(1 - p)
}

/**
 * t for a website's scroll: `tops[i]` is the scroll at which section i's top reaches the
 * viewport's top; within a segment the arriving stop's ease shapes the progress
 */
export function scrollT(track: Track, scroll: number, tops: readonly number[]): number {
  const n = Math.min(tops.length, track.stops.length)
  if (n === 0 || scroll <= tops[0]!) return 0
  for (let i = 0; i < n - 1; i++) {
    const a = tops[i]!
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
