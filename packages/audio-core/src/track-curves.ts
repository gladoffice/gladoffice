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
    ...(before >= 0 ? [{ at: before, value: curveAt(points, before) }] : []),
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
  // a stretch may round two points to one frame: the earlier one goes a frame back, so a step stays
  for (let i = moved.length - 2; i >= 0; i--)
    if (moved[i]!.at >= moved[i + 1]!.at) moved[i] = { ...moved[i]!, at: moved[i + 1]!.at - 1 }
  return moved.filter((p) => p.at >= 0)
}

/** The track's curves after the edit, the same object where none moved, none when all were cut out. */
export function movedCurves(curves: TrackCurves | undefined, edit: Moved): TrackCurves | undefined {
  let out = curves
  for (const name of ['volume', 'pan'] as const) {
    const points = curves?.[name]
    if (!points) continue
    const moved = movedPoints(points, edit)
    if (moved !== points) out = withCurve(out, name, moved)
  }
  return out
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
