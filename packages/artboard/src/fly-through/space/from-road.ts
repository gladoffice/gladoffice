// SPDX-License-Identifier: Apache-2.0
/**
 * A depth road as a space (docs/spec/fly-through.md, 9.8): billboard i becomes a board at
 * x = bend × the road's half width, y = rise, z = −at[i], framed as the road frames it; the
 * stops' places along the way are the road's own (`at`), the camera turns at most 8° towards
 * its travel, the billboards show by the road's rule (`ahead`) and the scenery is the road's
 * theme or field. Pure: the file stays a road.
 */
import type { RoadFlyThrough, SpaceFlyThrough, FlyThroughStop } from '../../types-fly-through'
import type { Track } from '../track'
import { billboards, MAX_YAW } from '../road/camera'
import { rememberSpace } from './planes'

/** the road's space and its track (the road's stops with their boards), remembered for planes */
export function spaceOfRoad(
  road: RoadFlyThrough,
  track: Track,
): { flyThrough: SpaceFlyThrough; track: Track } {
  const boards = billboards(track, road)
  const stops: Record<string, FlyThroughStop> = {}
  const mapped: Track = {
    ...track,
    kind: 'space',
    stops: track.stops.map((s, i) => {
      const { x, z } = boards[i]!
      const stop: FlyThroughStop = { ...s.stop, board: { at: [x, s.stop.rise ?? 0, z] } }
      stops[s.id] = stop
      return { ...s, stop }
    }),
  }
  const flyThrough: SpaceFlyThrough = {
    kind: 'space',
    stops,
    ...(road.seed !== undefined ? { seed: road.seed } : {}),
    environment: { theme: road.theme, ...(road.field ? { field: road.field } : {}) },
    show: 'ahead',
    follow: MAX_YAW,
  }
  rememberSpace(
    mapped,
    flyThrough,
    track.stops.map((s) => s.at),
  )
  return { flyThrough, track: mapped }
}
