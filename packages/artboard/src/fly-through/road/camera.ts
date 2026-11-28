// SPDX-License-Identifier: Apache-2.0
/**
 * The depth road's measures (docs/spec/fly-through.md, 3.3): its units, the billboards on
 * the road and the rule by which they show. The camera's path and the planes are the space
 * engine's (`./space`, 9.8). Pure and Node-safe.
 *
 * Units are the light field's (docs/spec/video.md, 14): one unit is one pixel of a 1080 px
 * high frame, so a road looks the same at any frame size; `unitPx` turns them into the
 * frame's CSS px. Travel is along −z: stop i's billboard stands at z = −at[i].
 */
import type { Track } from '../track'
import type { FieldCamera } from '../../types-lightfield'
import type { RoadFlyThrough } from '../../types-fly-through'

const RAD = Math.PI / 180
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const clamp01 = (v: number) => clamp(v, 0, 1)
const smooth = (v: number) => {
  const x = clamp01(v)
  return x * x * (3 - 2 * x)
}

/** the frame height the units are pixels of */
export const UNIT_HEIGHT = 1080
/** the camera's vertical field of view, degrees (the light field's default) */
export const ROAD_FOV = 42
/** the distance at which a frame-sized billboard fills the frame: height / (2 tan(fov / 2)) */
export const REST_DISTANCE = UNIT_HEIGHT / (2 * Math.tan((ROAD_FOV / 2) * RAD))
/** the most the camera turns to follow the road, degrees */
export const MAX_YAW = 8
/** billboards ahead show at most this many stops past the camera */
export const AHEAD = 3
/** a billboard this far ahead (units) has faded out */
const FADE_FAR = 9000
/** a passed billboard has faded out this far past its stop, before the camera reaches it */
const PASS_FADE = 0.6 * REST_DISTANCE
/** the arriving billboard fades in over this share of the move */
const ARRIVE_IN = 0.25

/** CSS px of the frame per road unit */
export const unitPx = (track: Pick<Track, 'height'>) => track.height / UNIT_HEIGHT

/**
 * The road's half width in units: the fly-through's `width`, else the frame's width. `planes` gets
 * only the track, so the layer and the still remember each track's fly-through here.
 */
const flyThroughs = new WeakMap<Track, RoadFlyThrough>()
export function rememberFlyThrough(track: Track, flyThrough: RoadFlyThrough): void {
  flyThroughs.set(track, flyThrough)
}
/** the road a track was last given with (`rememberFlyThrough`) */
export const roadOf = (track: Track): RoadFlyThrough | undefined => flyThroughs.get(track)
export function halfWidth(track: Track, flyThrough = flyThroughs.get(track)): number {
  return flyThrough?.width ?? track.width / unitPx(track)
}

export interface Billboard {
  x: number
  z: number
}

/** each stop's billboard: z = −at[i], x = bend × the road's half width */
export function billboards(track: Track, flyThrough?: RoadFlyThrough): Billboard[] {
  const w = halfWidth(track, flyThrough)
  return track.stops.map((s) => ({ x: clamp(s.stop.bend ?? 0, -1, 1) * w || 0, z: -s.at || 0 }))
}

export interface RoadCamera {
  x: number
  y: number
  z: number
  /** degrees it is turned from −z, positive towards +x */
  yaw: number
  /** the distance travelled: worldAt(t) */
  travel: number
}

/** the light field's camera for the road's: at the same place, looking along its yaw */
export function fieldCamera(cam: RoadCamera): FieldCamera {
  const yaw = cam.yaw * RAD
  return {
    x: cam.x,
    y: cam.y,
    z: cam.z,
    tx: cam.x + REST_DISTANCE * Math.sin(yaw),
    ty: cam.y,
    tz: cam.z - REST_DISTANCE * Math.cos(yaw),
    fov: ROAD_FOV,
  }
}

/** a billboard `ahead` units past the camera's rest point: its light by its distance */
export const distanceFade = (ahead: number) => clamp01(1 - ahead / FADE_FAR)

/**
 * A billboard's place before the camera at t: its opacity and its distance ahead (units);
 * `ats` the stops' places along the way (a road's `at`, or a space's path lengths, 9.3)
 */
export function billboardShot(
  ats: readonly number[],
  t: number,
  i: number,
  travel: number,
): { opacity: number; ahead: number } {
  const last = Math.max(0, ats.length - 1)
  const c = clamp(t, 0, last)
  const a = Math.floor(c)
  const u = c - a
  const ahead = ats[i]! - travel
  let opacity: number
  if (i <= a) opacity = 1 - smooth(-ahead / PASS_FADE)
  else if (i > a + AHEAD) opacity = 0
  else {
    // the arriving one fades in as the move starts, those past it show only in flight
    const gate = i === a + 1 ? smooth(u / ARRIVE_IN) : Math.sin(Math.PI * u)
    opacity = gate * distanceFade(ahead)
  }
  return { opacity: Math.max(0, opacity), ahead }
}
