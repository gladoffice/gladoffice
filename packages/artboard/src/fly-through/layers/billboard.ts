// SPDX-License-Identifier: Apache-2.0
/**
 * A background layer in the space engine (docs/spec/fly-through.md, 12.2), pure: depth 0
 * stands (the backdrop); a layer of depth d is a billboard at L = D / d in front of the first
 * stop's eye, facing it, L / D times the frame so it fills the frame there. It keeps its
 * distance as the camera travels along the first stop's line of sight (never passed) and stays
 * in the world sideways and up and down, so it shifts by d of what the boards shift. Drawn as
 * the 2D matrix through three of its corners.
 */
import type { Vec3 } from '../../types-fly-through'
import type { SpaceCamera } from '../space/path'
import { focalPx, viewMatrix, type Mat4 } from '../view'
import type { Mat } from './place'

const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]

/** nearer than this many units in front of the camera, a billboard is not drawn */
const NEAR = 1

const RAD = Math.PI / 180
const dot = (a: readonly number[], b: readonly number[]) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!

/** world → camera through a column-major view matrix */
const toCamera = (v: Mat4, p: Vec3): Vec3 => [
  v[0]! * p[0] + v[4]! * p[1] + v[8]! * p[2] + v[12]!,
  v[1]! * p[0] + v[5]! * p[1] + v[9]! * p[2] + v[13]!,
  v[2]! * p[0] + v[6]! * p[1] + v[10]! * p[2] + v[14]!,
]

/**
 * The matrix of a layer of depth `d` seen by `cam`, `cam0` the first stop's camera, on a frame
 * `width × height` px with `unit` px a world unit; null when it is behind the camera
 */
export function billboardMatrix(
  cam: SpaceCamera,
  cam0: SpaceCamera,
  d: number,
  frame: { width: number; height: number },
  unit: number,
): Mat | null {
  if (d <= 0) return IDENTITY
  const { width: W, height: H } = frame
  const v0 = viewMatrix(cam0.eye, cam0.target, cam0.up, cam0.roll)
  // the first camera's axes: right, up and its line of sight (rows of its view)
  const right: Vec3 = [v0[0]!, v0[4]!, v0[8]!]
  const top: Vec3 = [v0[1]!, v0[5]!, v0[9]!]
  const ahead: Vec3 = [-v0[2]!, -v0[6]!, -v0[10]!]
  // the rest distance at which the frame fills the first camera's view, units
  const D = H / unit / 2 / Math.tan((cam0.fov / 2) * RAD)
  const L = D / d
  const travel = dot(
    [cam.eye[0] - cam0.eye[0], cam.eye[1] - cam0.eye[1], cam.eye[2] - cam0.eye[2]],
    ahead,
  )
  const c = cam0.eye.map((e, k) => e + ahead[k]! * (L + travel)) as Vec3
  // a layer px in world units at the billboard's distance
  const u = L / D / unit
  const world = (x: number, y: number): Vec3 =>
    c.map((v, k) => v + right[k]! * (x - W / 2) * u - top[k]! * (y - H / 2) * u) as Vec3
  const view = viewMatrix(cam.eye, cam.target, cam.up, cam.roll)
  const f = focalPx(H, cam.fov)
  const screen = (x: number, y: number): [number, number] | null => {
    const p = toCamera(view, world(x, y))
    const depth = -p[2]
    if (depth < NEAR) return null
    return [W / 2 + (f * p[0]) / depth, H / 2 - (f * p[1]) / depth]
  }
  const p0 = screen(0, 0)
  const p1 = screen(W, 0)
  const p2 = screen(0, H)
  if (!p0 || !p1 || !p2) return null
  return [
    (p1[0] - p0[0]) / W,
    (p1[1] - p0[1]) / W,
    (p2[0] - p0[0]) / H,
    (p2[1] - p0[1]) / H,
    p0[0],
    p0[1],
  ]
}
