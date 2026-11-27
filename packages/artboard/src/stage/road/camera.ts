// SPDX-License-Identifier: Apache-2.0
/**
 * The depth road's camera (docs/spec/slides-stage.md, 3.3): the billboards on the road, the
 * camera's path through them and the planes the host lays the slides out by (2.4). Pure and
 * Node-safe.
 *
 * Units are the light field's (docs/spec/video.md, 14): one unit is one pixel of a 1080 px
 * high frame, so a road looks the same at any frame size; `unitPx` turns them into the
 * frame's CSS px. Travel is along −z: stop i's billboard stands at z = −at[i].
 */
import type { PlaneShot } from '../kind'
import { worldAt } from '../driver'
import type { Track } from '../track'
import type { FieldCamera } from '../../types-lightfield'
import type { RoadStage } from '../../types-stage'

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
 * The road's half width in units: the stage's `width`, else the frame's width. `planes` gets
 * only the track, so the layer and the still remember each track's stage here.
 */
const stages = new WeakMap<Track, RoadStage>()
export function rememberStage(track: Track, stage: RoadStage): void {
  stages.set(track, stage)
}
export function halfWidth(track: Track, stage = stages.get(track)): number {
  return stage?.width ?? track.width / unitPx(track)
}

export interface Billboard {
  x: number
  z: number
}

/** each stop's billboard: z = −at[i], x = bend × the road's half width */
export function billboards(track: Track, stage?: RoadStage): Billboard[] {
  const w = halfWidth(track, stage)
  return track.stops.map((s) => ({ x: clamp(s.stop.bend ?? 0, -1, 1) * w || 0, z: -s.at || 0 }))
}

export interface RoadCamera {
  x: number
  /** the camera stands at y 0 */
  z: number
  /** degrees it is turned from −z, positive towards +x */
  yaw: number
  /** the distance travelled: worldAt(t) */
  travel: number
}

/**
 * The slope dx/ds (s the distance travelled) the path has at stop i: Catmull-Rom's chord
 * through the stops either side (one-sided at the ends), so the path is smooth through it.
 */
function tangent(track: Track, xs: number[], i: number): number {
  const n = xs.length - 1
  const a = Math.max(0, i - 1)
  const b = Math.min(n, i + 1)
  const ds = track.stops[b]!.at - track.stops[a]!.at
  return ds > 0 ? (xs[b]! - xs[a]!) / ds : 0
}

/**
 * The camera at driver t: on a Hermite curve in x against the distance travelled with
 * Catmull-Rom tangents (smooth through the stops), at the rest distance in front of the
 * billboard at each stop. It turns to follow the curve, at most MAX_YAW, easing to no turn
 * at each stop so that a billboard at rest fills the frame exactly.
 */
export function cameraAt(track: Track, t: number, stage?: RoadStage): RoadCamera {
  const stops = track.stops
  if (stops.length === 0) return { x: 0, z: REST_DISTANCE, yaw: 0, travel: 0 }
  const xs = billboards(track, stage).map((b) => b.x)
  const last = stops.length - 1
  const c = clamp(t, 0, last)
  const travel = worldAt(track, c)
  const i = Math.min(Math.floor(c), Math.max(0, last - 1))
  const j = Math.min(i + 1, last)
  const h = stops[j]!.at - stops[i]!.at
  const z = -travel + REST_DISTANCE || 0
  if (i === j || h <= 0) {
    const x = xs[Math.round(c)]!
    return { x, z, yaw: 0, travel }
  }
  const u = clamp01((travel - stops[i]!.at) / h)
  const m0 = tangent(track, xs, i) * h
  const m1 = tangent(track, xs, j) * h
  const u2 = u * u
  const u3 = u2 * u
  const x =
    (2 * u3 - 3 * u2 + 1) * xs[i]! +
    (u3 - 2 * u2 + u) * m0 +
    (-2 * u3 + 3 * u2) * xs[j]! +
    (u3 - u2) * m1
  // dx/ds of the curve, turned into an angle and held to the limit
  const slope =
    ((6 * u2 - 6 * u) * xs[i]! +
      (3 * u2 - 4 * u + 1) * m0 +
      (-6 * u2 + 6 * u) * xs[j]! +
      (3 * u2 - 2 * u) * m1) /
    h
  const yaw =
    u > 0 && u < 1 ? clamp(Math.atan(slope) / RAD, -MAX_YAW, MAX_YAW) * Math.sin(Math.PI * u) : 0
  return { x, z, yaw, travel }
}

/** the light field's camera for the road's: at the same place, looking along its yaw */
export function fieldCamera(cam: RoadCamera): FieldCamera {
  const yaw = cam.yaw * RAD
  return {
    x: cam.x,
    y: 0,
    z: cam.z,
    tx: cam.x + REST_DISTANCE * Math.sin(yaw),
    ty: 0,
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

const px = (v: number) => `${Math.round(v * 100) / 100 || 0}px`

/**
 * The stops' contents at t (2.4): each a frame-sized billboard placed in front of the camera
 * in a box with `perspective` REST_DISTANCE × unitPx (the frame's D); a turned camera turns
 * the planes about itself. Only the stop itself shows at rest.
 */
export function roadPlanes(track: Track, t: number, stage?: RoadStage): PlaneShot[] {
  const n = track.stops.length
  if (n === 0) return []
  const k = unitPx(track)
  const cam = cameraAt(track, t, stage)
  const boards = billboards(track, stage)
  const d = REST_DISTANCE * k
  const turn = cam.yaw
    ? `translateZ(${px(d)}) rotateY(${+cam.yaw.toFixed(3)}deg) translateZ(${px(-d)}) `
    : ''
  const shots: PlaneShot[] = []
  const ats = track.stops.map((s) => s.at)
  for (let i = 0; i < n; i++) {
    const { opacity, ahead } = billboardShot(ats, t, i, cam.travel)
    if (opacity <= 0) continue
    shots.push({
      index: i,
      transform: `${turn}translate3d(${px((boards[i]!.x - cam.x) * k)}, 0px, ${px(-ahead * k)})`,
      opacity: Math.round(opacity * 1e4) / 1e4,
      z: n - i,
    })
  }
  return shots
}
