// SPDX-License-Identifier: Apache-2.0
/** The `setTrackCurve` op (docs/spec/audio.md, Curves): a track's volume or pan over time. */
import { PAN_CURVE, VOLUME_CURVE, type CurvePoint } from '@gladoffice/gladformat/curve'
import { OpError, type JsonSchema } from '@gladoffice/platform/op-catalog'
import type { AudioDoc } from './model'
import { LIMITS } from './project-fields'
import { withCurve, type CurveName } from './track-curves'

const RANGES = { volume: VOLUME_CURVE, pan: PAN_CURVE }
const seconds = (description: string): JsonSchema => ({ type: 'number', description, minimum: 0 })

export const CURVE_OPS = {
  setTrackCurve: {
    group: 'tracks',
    fields: {
      track: {
        type: 'string',
        description: 'track id from audio_read (default: the selected track, else the first)',
      },
      param: {
        type: 'string',
        enum: Object.keys(RANGES),
        description: `volume: dB added to the track's volume, ${VOLUME_CURVE.min} (silence) to ${VOLUME_CURVE.max}; pan: -1 left to 1 right, in place of the track's pan`,
      },
      points: {
        type: 'array',
        maxItems: LIMITS.curvePoints,
        description: 'the points, in any order; [] removes them',
        items: {
          type: 'object',
          properties: { at: seconds('seconds on the timeline'), value: { type: 'number' } },
          required: ['at', 'value'],
        },
      },
      from: seconds('replace only the points from here, seconds (default: the whole curve)'),
      to: seconds('to here, seconds (default: to the end)'),
    },
    required: ['param', 'points'],
  },
}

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
