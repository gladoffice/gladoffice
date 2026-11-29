// SPDX-License-Identifier: Apache-2.0
/**
 * The depth road drawn by the space engine (docs/spec/fly-through.md, 3.3 and 9.8): the
 * road's camera and its planes are a space's (`spaceOfRoad`: the billboards as boards, the
 * road's gaps as the stops' places, the camera turning at most MAX_YAW towards its travel).
 * Pure and Node-safe.
 */
import type { PlaneShot } from '../kind'
import { trackFlyThrough, type Track } from '../track'
import type { RoadFlyThrough, SpaceFlyThrough } from '../../types-fly-through'
import { spaceOfRoad } from '../space/from-road'
import { spacePlanes, spaceShot } from '../space/planes'
import { spaceLayerMatrices, spaceLayers } from '../space/back'
import { drawnLayers } from '../layers/fit'
import { REST_DISTANCE, roadOf, type RoadCamera } from './camera'

/** each track's space, made once for the road it was made from */
const spaces = new WeakMap<
  Track,
  { road: RoadFlyThrough; flyThrough: SpaceFlyThrough; track: Track }
>()

/** the road a track was made for or remembered with */
function roadOfTrack(track: Track): RoadFlyThrough {
  const made = roadOf(track) ?? trackFlyThrough(track)
  return made?.kind === 'road' ? made : { kind: 'road', theme: '' }
}

function spaced(track: Track, road: RoadFlyThrough = roadOfTrack(track)) {
  let made = spaces.get(track)
  if (!made || made.road !== road) {
    made = { road, ...spaceOfRoad(road, track) }
    spaces.set(track, made)
  }
  return made
}

/**
 * The camera at driver t (3.3, World): on the space's path through the billboards (a Hermite
 * curve in x and y against the distance travelled), the rest distance in front of
 * each billboard at its stop, turned towards its travel at most MAX_YAW, eased to none at
 * each stop
 */
export function cameraAt(track: Track, t: number, road?: RoadFlyThrough): RoadCamera {
  if (!track.stops.length) return { x: 0, y: 0, z: REST_DISTANCE, yaw: 0, travel: 0 }
  const s = spaced(track, road)
  const { camera, travel } = spaceShot(s.track, t, s.flyThrough)
  const [dx, , dz] = camera.target.map((v, k) => v - camera.eye[k]!)
  const yaw = (Math.atan2(dx!, -dz!) * 180) / Math.PI || 0
  const [x, y, z] = camera.eye
  return { x, y, z, yaw, travel }
}

/** the road's sky layers (12.1) laid out and their matrices at t, through its space (12.2) */
export function roadLayers(track: Track, road: RoadFlyThrough) {
  const s = spaced(track, road)
  const flyThrough = { ...s.flyThrough, layers: drawnLayers(road), assets: road.assets }
  const placed = spaceLayers(flyThrough, s.track)
  return {
    placed,
    at: (t: number, light: boolean) =>
      spaceLayerMatrices(flyThrough, s.track, placed, t, { light }),
  }
}

/** the stops' contents at t (2.4): the space's planes, each with the road's perspective */
export function roadPlanes(track: Track, t: number, road?: RoadFlyThrough): PlaneShot[] {
  if (track.scenery) return []
  const s = spaced(track, road)
  return spacePlanes(s.track, t, s.flyThrough)
}
