// SPDX-License-Identifier: Apache-2.0
/**
 * A value over time: a track's volume or pan in Music and Audio (docs/format/gladmusic.md and
 * gladaudio.md, Curves). Points stand in order, one at a place; between two of them the value
 * moves in a straight line, and before the first and after the last it holds theirs.
 */
export interface CurvePoint {
  at: number
  value: number
}

/** dB added to the track's own level; the lowest is silence */
export const VOLUME_CURVE = { min: -60, max: 12 } as const
/** the pan itself, in place of the track's */
export const PAN_CURVE = { min: -1, max: 1 } as const

export const volumeCurveGain = (db: number) => (db <= VOLUME_CURVE.min ? 0 : 10 ** (db / 20))

/** The first point after `at`; `points.length` when there is none. */
function pointAfter(points: readonly CurvePoint[], at: number): number {
  let low = 0
  let high = points.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (points[mid]!.at > at) high = mid
    else low = mid + 1
  }
  return low
}

/** The curve's value at a place; it has at least one point. */
export function curveAt(points: readonly CurvePoint[], at: number): number {
  const next = pointAfter(points, at)
  const [a, b] = [points[next - 1], points[next]]
  if (!a || !b) return (a ?? b)!.value
  return a.value + ((b.value - a.value) * (at - a.at)) / (b.at - a.at)
}

/** The curve from `from` to `to` alone, its places counted from `from`. */
export function curvePart(points: readonly CurvePoint[], from: number, to: number): CurvePoint[] {
  const inside = points.filter((p) => p.at > from && p.at < to)
  return [
    { at: 0, value: curveAt(points, from) },
    ...inside.map((p) => ({ at: p.at - from, value: p.value })),
    { at: to - from, value: curveAt(points, to) },
  ]
}

/** Multiplies samples, the first of them at `from`, by what `gain` makes of the curve there. */
export function applyCurve(
  samples: Float32Array,
  points: readonly CurvePoint[],
  from: number,
  gain: (value: number) => number,
): void {
  for (let i = 0; i < samples.length;) {
    const next = pointAfter(points, from + i)
    const [a, b] = [points[next - 1], points[next]]
    const stop = b ? Math.min(samples.length, Math.ceil(b.at - from)) : samples.length
    if (!a || !b || a.value === b.value) {
      const held = gain((a ?? b)!.value)
      for (; i < stop; i++) samples[i] = samples[i]! * held
    } else {
      const slope = (b.value - a.value) / (b.at - a.at)
      for (; i < stop; i++) samples[i] = samples[i]! * gain(a.value + slope * (from + i - a.at))
    }
  }
}
