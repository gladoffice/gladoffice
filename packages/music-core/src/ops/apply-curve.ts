// SPDX-License-Identifier: Apache-2.0
/** `setTrackCurve` (docs/spec/music/format-ops.md): a track's volume or pan over time. */
import type { CurvePoint } from '@gladoffice/gladformat/curve'
import { CURVE_RANGES, MAX_BAR_POINTS, setBarCurve } from '../curves'
import { sectionContexts, type MusicDoc } from '../model'
import { rejected } from './catalog'
import { findBar, findSection, findTrack } from './helpers'
import type { MusicOp } from './schemas'

export function setTrackCurve(
  doc: MusicDoc,
  op: Extract<MusicOp, { op: 'setTrackCurve' }>,
): string {
  const section = findSection(doc, op.section)
  const track = findTrack(doc, op.track)
  const last = op.toBar ?? op.bar
  findBar(section, last)
  if (last < op.bar) throw rejected('toBar is before bar', op.op)
  const { min, max } = CURVE_RANGES[op.param]
  const contexts = sectionContexts(doc, section)
  const bars = new Map<number, CurvePoint[]>()
  for (let b = op.bar; b <= last; b++) bars.set(b, [])
  for (const { bar = op.bar, at = 0, value } of op.points) {
    const points = bars.get(bar)
    if (!points) throw rejected(`bar ${bar} is not one of bars ${op.bar} to ${last}`, op.op)
    if (at >= contexts[bar - 1]!.ticks)
      throw rejected(
        `bar ${bar} has ${contexts[bar - 1]!.ticks} ticks; ${at} is past its end`,
        op.op,
      )
    if (value < min || value > max)
      throw rejected(`${op.param} goes from ${min} to ${max}, not ${value}`, op.op)
    if (points.some((p) => p.at === at))
      throw rejected(`two points at tick ${at} of bar ${bar}`, op.op)
    if (points.length === MAX_BAR_POINTS)
      throw rejected(`a bar keeps at most ${MAX_BAR_POINTS} points of a curve`, op.op)
    points.push({ at, value })
  }
  for (const [b, points] of bars)
    setBarCurve(
      section.bars[b - 1]!,
      track.id,
      op.param,
      points.sort((p, q) => p.at - q.at),
    )
  const where = `${section.name} bar${last > op.bar ? `s ${op.bar} to ${last}` : ` ${op.bar}`}`
  return op.points.length
    ? `${track.name}: ${op.points.length} ${op.param} points in ${where}`
    : `${track.name}: no ${op.param} points in ${where}`
}
