// SPDX-License-Identifier: Apache-2.0
// Sampled motion as few keyframes with easing, and where it repeats (docs/spec/svg-record.md).
import type { Easing } from '../model/types'

/** One value per channel, and how far off each may be. */
export interface Series {
  rows: number[][]
  tolerance: number[]
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** A step from one frame to the next, not a fast move: nothing near it moves at that rate. */
export function jumpsAfter({ rows, tolerance }: Series, index: number): boolean {
  const step = (at: number) =>
    at < 0 || at + 1 >= rows.length
      ? 0
      : Math.max(...tolerance.map((t, c) => Math.abs(rows[at + 1]![c]! - rows[at]![c]!) / t))
  return step(index) > 2 && step(index) > 8 * Math.max(step(index - 1), step(index + 1))
}

/**
 * The cubic easing that takes one channel from row `i` to row `j` through those between, or
 * null. Its handles' x at a third and two thirds make time run evenly, which leaves a linear
 * least-squares fit of their y.
 */
function curveBetween({ rows, tolerance }: Series, times: number[], i: number, j: number) {
  const from = rows[i]![0]!
  const change = rows[j]![0]! - from
  if (tolerance.length !== 1 || Math.abs(change) < tolerance[0]!) return null
  let [aa, ab, bb, ay, by] = [0, 0, 0, 0, 0]
  const at = (k: number) => {
    const u = (times[k]! - times[i]!) / (times[j]! - times[i]!)
    return { u, a: 3 * (1 - u) ** 2 * u, b: 3 * (1 - u) * u ** 2 }
  }
  for (let k = i + 1; k < j; k += 1) {
    const { u, a, b } = at(k)
    const y = (rows[k]![0]! - from) / change - u ** 3
    aa += a * a
    ab += a * b
    bb += b * b
    ay += a * y
    by += b * y
  }
  const det = aa * bb - ab * ab
  if (Math.abs(det) < 1e-12) return null
  const p1 = (ay * bb - by * ab) / det
  const p2 = (by * aa - ay * ab) / det
  // steeper handles leave the curve editor's box
  if (Math.min(p1, p2) < -1 || Math.max(p1, p2) > 2) return null
  for (let k = i + 1; k < j; k += 1) {
    const { u, a, b } = at(k)
    if (Math.abs(from + change * (a * p1 + b * p2 + u ** 3) - rows[k]![0]!) > tolerance[0]!)
      return null
  }
  const round = (value: number) => Math.round(value * 1e4) / 1e4
  return { p1: { x: 0.3333, y: round(p1) }, p2: { x: 0.6667, y: round(p2) } }
}

function easingBetween(series: Series, times: number[], i: number, j: number): Easing | null {
  const { rows, tolerance } = series
  let straight = true
  for (let k = i + 1; k < j && straight; k += 1) {
    const u = (times[k]! - times[i]!) / (times[j]! - times[i]!)
    straight = tolerance.every(
      (t, c) => Math.abs(lerp(rows[i]![c]!, rows[j]![c]!, u) - rows[k]![c]!) <= t,
    )
  }
  if (straight) return { kind: 'linear' }
  const curve = curveBetween(series, times, i, j)
  return curve && { kind: 'bezier', ...curve }
}

/** The rows to key, each with the easing to the next; none where nothing changes. */
export function fitKeys(series: Series, times: number[]): Array<{ row: number; easing: Easing }> {
  const { rows, tolerance } = series
  const last = rows.length - 1
  if (rows.every((row) => tolerance.every((t, c) => Math.abs(row[c]! - rows[0]![c]!) <= t / 5)))
    return []
  const keys: Array<{ row: number; easing: Easing }> = []
  let i = 0
  while (i < last) {
    if (jumpsAfter(series, i)) {
      keys.push({ row: i, easing: { kind: 'hold' } })
      i += 1
      continue
    }
    let j = i + 1
    let easing: Easing = { kind: 'linear' }
    while (j < last && !jumpsAfter(series, j)) {
      const longer = easingBetween(series, times, i, j + 1)
      if (!longer) break
      easing = longer
      j += 1
    }
    keys.push({ row: i, easing })
    i = j
  }
  keys.push({ row: last, easing: { kind: 'linear' } })
  return keys
}

/** How long to keep: to the frame where it repeats, stops, or neither. */
export type Span = { kind: 'still' | 'loop' | 'endless'; frames: number }

/** what counts as repeating is seen half as long again */
const REPEATED = 0.5
/** stands still for a second: it has ended */
const STILL = 30
/** motion that never repeats: its first ten seconds */
const ENDLESS = 300
/** periods are looked for between frames too, as most are no whole number of them */
const PART = 20

/** Where the drawing as a whole repeats or stops. */
export function spanOf(all: Series[]): Span {
  const last = (all[0]?.rows.length ?? 1) - 1
  /** each channel that changes, in units of its tolerance */
  const moving = all.flatMap(({ rows, tolerance }) =>
    tolerance.flatMap((t, c) => {
      const values = rows.map((row) => row[c]! / t)
      return values.some((value) => value !== values[0]) ? [values] : []
    }),
  )
  const differs = (a: number, b: number) => Math.abs(a - b) > 0.1
  /** the frame from which on nothing moves, however slowly; 0: it never did */
  let rest = 0
  for (const values of moving)
    for (let k = last - 1; k >= rest; k -= 1) if (differs(values[k]!, values[last]!)) rest = k + 1
  if (rest === 0) return { kind: 'still', frames: 0 }
  /** the first frame that is not as the start */
  let begins = last
  for (const values of moving) {
    const first = values.findIndex((value) => differs(value, values[0]!))
    if (first > 0) begins = Math.min(begins, first)
  }

  /** how far the drawing is from itself `period` frames later; null when somewhere it differs */
  const distance = (period: number): number | null => {
    let sum = 0
    const whole = Math.floor(period)
    const frames = last - whole
    for (const values of moving)
      for (let k = 0; k < frames; k += 1) {
        const [a, b, own] = [values[k + whole]!, values[k + whole + 1]!, values[k]!]
        // a jump between two frames may fall on either side
        if (own < Math.min(a, b) - 1 || own > Math.max(a, b) + 1) return null
        sum += Math.abs(own - lerp(a, b, period - whole))
      }
    return sum / frames
  }
  let left = false
  let best: { period: number; off: number } | null = null
  // what is seen twice must hold some of the motion: a long rest repeats in any drawing
  const longest = Math.min(last / (1 + REPEATED), last - begins - 1)
  for (let k = PART; k / PART <= longest; k += 1) {
    const off = distance(k / PART)
    if (off === null) {
      if (best) break
      left = true
    } else if (left && (!best || off < best.off)) best = { period: k / PART, off }
  }
  if (best) return { kind: 'loop', frames: best.period }
  if (rest <= last - STILL) return { kind: 'still', frames: rest }
  return { kind: 'endless', frames: Math.min(last, ENDLESS) }
}
