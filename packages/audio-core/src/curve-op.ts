// SPDX-License-Identifier: Apache-2.0
/**
 * Runs the `setTrackCurve` op (docs/spec/audio.md, Curves): a track's volume or pan over time.
 * Loaded with the curve's lane or a batch that names the op, not with the editor's first open.
 */
import type { CurvePoint } from '@gladoffice/gladformat/curve'
import { OpError } from '@gladoffice/platform/op-catalog'
import type { AudioDoc } from './model'
import { RANGES } from './ops-curves'
import { LIMITS } from './project-fields'
import { withCurve, type CurveName } from './track-curves'

/** The points an op gives, in frames and in order; each fault names its point. */
function pointsOf(
  raw: unknown,
  name: CurveName,
  rate: number,
  [from, to]: [number, number],
  usage: string,
): CurvePoint[] {
  const refuse = (why: string): never => {
    throw new OpError(`points: ${why}`, 'op_rejected', { usage })
  }
  const { min, max } = RANGES[name]
  const last = LIMITS.timelineSeconds * rate
  const points = (raw as Record<string, unknown>[]).map((p, i) => {
    const { at, value } = p ?? {}
    if (typeof at !== 'number' || typeof value !== 'number')
      return refuse(`${i}: must be {at, value}`)
    const frame = Math.round(at * rate)
    if (!(frame >= from && frame <= Math.min(to, last)))
      refuse(`${i}.at: ${at} s is outside the part to replace`)
    if (!(value >= min && value <= max)) refuse(`${i}.value: must be from ${min} to ${max}`)
    return { at: frame, value }
  })
  points.sort((a, b) => a.at - b.at)
  const twice = points.find((p, i) => p.at === points[i + 1]?.at)
  if (twice) refuse(`two at ${twice.at / rate} s`)
  return points
}

export function applyCurveOp(
  doc: AudioDoc,
  op: Record<string, unknown>,
  id: string,
  usage: string,
): string {
  const rate = doc.sampleRate
  const track = doc.track(id)
  const name = op.param as CurveName
  const from = Math.round(((op.from as number | undefined) ?? 0) * rate)
  const to = op.to === undefined ? Infinity : Math.round((op.to as number) * rate)
  if (to < from) throw new OpError('to: must not be before from', 'out_of_range', { usage })
  const given = pointsOf(op.points, name, rate, [from, to], usage)
  const old = track.curves?.[name] ?? []
  const points = [...old.filter((p) => p.at < from), ...given, ...old.filter((p) => p.at > to)]
  doc.setTrack(id, { curves: withCurve(track.curves, name, points) })
  return points.length
    ? `set the ${name} curve of ${track.name} (${id}): ${points.length} points`
    : `removed the ${name} curve of ${track.name} (${id})`
}
