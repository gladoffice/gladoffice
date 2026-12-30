// SPDX-License-Identifier: Apache-2.0
/**
 * A track's volume and pan over time (docs/format/gladaudio.md, Curves), points in frames of
 * the timeline: what an edit does to them, as `label-moves.ts` for the labels.
 */
import { curveAt, type CurvePoint } from '@gladoffice/gladformat/curve'
import type { Moved } from './label-moves'

export interface TrackCurves {
  /** dB added to the track's volume; the lowest is silence */
  readonly volume?: readonly CurvePoint[]
  /** the pan itself, in place of the track's */
  readonly pan?: readonly CurvePoint[]
}
export type CurveName = keyof TrackCurves

/**
 * The points after the edit: what follows the edited part moves with its sound, and the curve
 * keeps its value on both sides of the place where something was cut out or put in.
 */
function movedPoints(points: readonly CurvePoint[], edit: Moved): readonly CurvePoint[] {
  const { from, to, length, how } = edit
  if (length === to - from || points.at(-1)!.at <= from) return points
  // of a cut only the frame before it and the one after it are left to hold the two values
  const before = length ? from : from - 1
  const place = (at: number) => from + Math.round(((at - from) * length) / (to - from))
  const inside = points.filter((p) => p.at > from && p.at < to)
  const moved = [
    ...points.filter((p) => p.at < before),
    ...(before >= 0 ? [{ at: before, value: curveAt(points, from) }] : []),
    ...(how === 'stretched'
      ? inside.map((p) => ({ at: place(p.at), value: p.value }))
      : length > to - from
        ? inside
        : []),
    ...(to < Infinity ? [{ at: from + length, value: curveAt(points, to) }] : []),
    ...points
      .filter((p) => p.at > to)
      .map((p) => ({ at: p.at - to + from + length, value: p.value })),
  ]
  // a stretch may round two points to one frame
  return moved.filter((p, i) => i === 0 || p.at > moved[i - 1]!.at)
}

/** The track's curves after the edit, the same object where none moved. */
export function movedCurves(curves: TrackCurves, edit: Moved): TrackCurves {
  const out: TrackCurves = {
    ...(curves.volume ? { volume: movedPoints(curves.volume, edit) } : {}),
    ...(curves.pan ? { pan: movedPoints(curves.pan, edit) } : {}),
  }
  return out.volume === curves.volume && out.pan === curves.pan ? curves : out
}

/** The curves with this one's points replaced; none left: undefined. */
export function withCurve(
  curves: TrackCurves | undefined,
  name: CurveName,
  points: readonly CurvePoint[],
): TrackCurves | undefined {
  const { [name]: _, ...rest } = curves ?? {}
  if (points.length) return { ...rest, [name]: points }
  return Object.keys(rest).length ? rest : undefined
}
