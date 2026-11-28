// SPDX-License-Identifier: Apache-2.0
/**
 * A space's boards and views with their defaults filled in (docs/spec/fly-through.md, 9.2
 * and 9.5): a stop's view is its own, else over the globe at its city, else the one framing its
 * board; a stop's board is its own, else (a stop with its own view or a city) the one its view
 * frames, else 3000 units ahead of the previous board, turned as it is. Pure and Node-safe.
 */
import type { FlyThroughStop } from '../../types-fly-through'
import type { SpacePose, SpaceView, Vec3 } from '../../types-fly-through-space'
import { REST_DISTANCE, ROAD_FOV } from '../road/camera'
import { placeMatrix } from '../view'

/** a stop without a board stands this far ahead of the previous one (the road's gap) */
export const BOARD_GAP = 3000
export const SPACE_FOV = ROAD_FOV
/** a city stop's camera stands this many radii above the surface unless it says */
export const GLOBE_ALTITUDE = 0.6

export interface ResolvedStop {
  board: Required<SpacePose>
  view: Required<SpaceView>
  /** the camera's up in the world */
  up: Vec3
  /** a city stop: the globe it flies over and the camera's height above its surface */
  orbit?: { center: Vec3; radius: number; alt: number }
  /** a camera stop: a view with no board of its own (docs/spec/fly-through.md, 11.2) */
  camera?: true
}

/** the first Earth at a stop: its centre, radius (units) and turn as a quaternion [x, y, z, w] */
export interface GlobeAt {
  center: Vec3
  radius: number
  quat: [number, number, number, number]
}

const RAD = Math.PI / 180
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
/** a direction (no move) through a matrix's turn */
const turnOf = (m: number[], [x, y, z]: Vec3): Vec3 => [
  m[0]! * x + m[4]! * y + m[8]! * z,
  m[1]! * x + m[5]! * y + m[9]! * z,
  m[2]! * x + m[6]! * y + m[10]! * z,
]
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

/** v turned by the quaternion q */
function rotate([qx, qy, qz, qw]: GlobeAt['quat'], [x, y, z]: Vec3): Vec3 {
  // t = 2 q × v; v' = v + w t + q × t
  const tx = 2 * (qy * z - qz * y)
  const ty = 2 * (qz * x - qx * z)
  const tz = 2 * (qx * y - qy * x)
  return [
    x + qw * tx + (qy * tz - qz * ty),
    y + qw * ty + (qz * tx - qx * tz),
    z + qw * tz + (qx * ty - qy * tx),
  ]
}

/**
 * The direction from a body's centre to latitude `lat`, longitude `lon` in its own frame: the
 * north pole +y, longitude 0 at +x, 90° east at −z (as three's sphere maps an equirectangular
 * picture)
 */
export const surfaceDir = (lat: number, lon: number): Vec3 => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.sin(lat * RAD),
  -Math.cos(lat * RAD) * Math.sin(lon * RAD),
]

/** the view over a city on the globe: looking straight down at it from its altitude */
function globeView(globe: NonNullable<FlyThroughStop['globe']>, at: GlobeAt): Required<SpaceView> {
  const dir = unit(rotate(at.quat, surfaceDir(globe.lat, globe.lon)))
  const alt = globe.alt ?? GLOBE_ALTITUDE * at.radius
  return {
    eye: add(at.center, dir, at.radius + alt),
    target: add(at.center, dir, at.radius),
    fov: SPACE_FOV,
    roll: 0,
  }
}

/** the board a view frames: at the rest distance before the eye, facing it */
function boardOf(view: Required<SpaceView>): Required<SpacePose> {
  const dir = unit(sub(view.target, view.eye))
  // the board's normal faces the eye: turned X then Y from facing +z
  const n: Vec3 = [-dir[0], -dir[1], -dir[2]]
  const rx = -Math.asin(Math.max(-1, Math.min(1, n[1]))) / RAD
  const ry = Math.atan2(n[0], n[2]) / RAD
  // at the rest distance a wider view sees more: the board grows with it to fill the frame
  const scale = Math.tan((view.fov / 2) * RAD) / Math.tan((SPACE_FOV / 2) * RAD)
  return { at: add(view.eye, dir, REST_DISTANCE), turn: [rx, ry, 0], scale }
}

/**
 * Each stop's board and view, in the stops' order; `globeAt(i)` the first Earth at stop i
 * (city stops; absent or null: a city stop frames its board)
 */
export function resolveSpace(
  stops: readonly FlyThroughStop[],
  globeAt?: (index: number) => GlobeAt | null,
): ResolvedStop[] {
  const out: ResolvedStop[] = []
  let prev: Required<SpacePose> | null = null
  const overviews: number[] = []
  for (const [i, stop] of stops.entries()) {
    // a camera stop (11.2): no board; its view its own, else the overview, filled in below
    if (stop.camera && !stop.view && !stop.globe) {
      overviews.push(i)
      out.push({
        board: { at: [0, 0, 0], turn: [0, 0, 0], scale: 1 },
        view: OVERVIEW_VIEW,
        up: [0, 1, 0],
        camera: true,
      })
      continue
    }
    const globe = stop.globe && !stop.view ? globeAt?.(i) : null
    const own: Required<SpaceView> | null = stop.view
      ? { fov: SPACE_FOV, roll: 0, ...stop.view }
      : globe
        ? globeView(stop.globe!, globe)
        : null
    let board: Required<SpacePose>
    if (stop.board)
      board = {
        at: stop.board.at,
        turn: stop.board.turn ?? [0, 0, 0],
        scale: stop.board.scale ?? 1,
      }
    else if (own) board = boardOf(own)
    else if (prev) {
      const forward = unit(turnOf(placeMatrix({ at: [0, 0, 0], turn: prev.turn }), [0, 0, -1]))
      board = { ...prev, at: add(prev.at, forward, BOARD_GAP) }
    } else board = { at: [0, 0, 0], turn: [0, 0, 0], scale: 1 }
    const m = placeMatrix({ at: [0, 0, 0], turn: board.turn })
    const normal = unit(turnOf(m, [0, 0, 1]))
    const up = unit(turnOf(m, [0, 1, 0]))
    const view = own ?? {
      eye: add(board.at, normal, REST_DISTANCE * board.scale),
      target: board.at,
      fov: SPACE_FOV,
      roll: 0,
    }
    const orbit =
      globe && own
        ? {
            center: globe.center,
            radius: globe.radius,
            alt: stop.globe!.alt ?? GLOBE_ALTITUDE * globe.radius,
          }
        : undefined
    out.push({
      board,
      view,
      up,
      ...(orbit ? { orbit } : {}),
      ...(stop.camera ? { camera: true } : {}),
    })
    // a camera stop with its own view stands for no board: the next one follows the last board
    if (!stop.camera) prev = board
  }
  if (overviews.length) {
    const view = overviewView(out.filter((s) => !s.camera).map((s) => s.board))
    for (const i of overviews) out[i] = { ...out[i]!, view }
  }
  return out
}

const OVERVIEW_VIEW: Required<SpaceView> = {
  eye: [0, 0, REST_DISTANCE],
  target: [0, 0, 0],
  fov: SPACE_FOV,
  roll: 0,
}
/** a board of scale 1 is the frame's size: its half diagonal at 16:9, units */
const HALF_DIAGONAL = Math.hypot(960, 540)

/**
 * The overview (11.2): looking at the centre of the boards from above their front (along
 * (0, 0.5, 1)), as far as fits the farthest board's corner in the fov
 */
function overviewView(boards: Required<SpacePose>[]): Required<SpaceView> {
  if (!boards.length) return OVERVIEW_VIEW
  const n = boards.length
  const target = [0, 1, 2].map((k) => boards.reduce((s, b) => s + b.at[k]!, 0) / n) as Vec3
  const reach = Math.max(
    ...boards.map((b) => Math.hypot(...sub(b.at, target)) + HALF_DIAGONAL * b.scale),
  )
  const distance = reach / Math.sin((SPACE_FOV / 2) * RAD)
  return { eye: add(target, unit([0, 0.5, 1]), distance), target, fov: SPACE_FOV, roll: 0 }
}
