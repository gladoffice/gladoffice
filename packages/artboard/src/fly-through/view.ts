// SPDX-License-Identifier: Apache-2.0
/**
 * The camera and the planes in 3D, shared by the fly-through kinds that place slides in a world
 * (docs/spec/fly-through.md, 9.3): a pose's matrix, a camera's view matrix, and the CSS
 * transform that shows a frame-sized plane (a slide) where it stands as the camera sees it.
 * Pure and Node-safe; no three.js, so the light runtimes use it.
 *
 * World: right-handed, y up, a plane at no turn faces +z; the camera looks down its −z.
 * CSS: y down, z towards the viewer, the box's `perspective` the camera's focal length in px.
 */
import {
  IDENTITY,
  invertAffine,
  mul,
  rotation,
  scale,
  translate,
  type Mat4,
  type Vec3,
} from '@gladoffice/scene3d-core/mat4'

export type { Mat4, Vec3 }

const RAD = Math.PI / 180

/** where something stands: its centre, its turn (degrees, X then Y then Z) and scale */
export interface Placement {
  at: Vec3
  turn?: Vec3
  scale?: number
}

/** the matrix of a placement: scaled, turned X then Y then Z, then moved */
export function placeMatrix({ at, turn, scale: s = 1 }: Placement): Mat4 {
  let m = scale([s, s, s])
  if (turn)
    for (const axis of [0, 1, 2] as const) if (turn[axis]) m = mul(rotation(axis, turn[axis]), m)
  return mul(translate(at), m)
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

/**
 * The camera's view matrix (world → camera): at `eye`, looking at `target`, `up` the
 * world's direction that shows up (absent +y; a look straight up or down takes −z), turned
 * by `roll` degrees about its line of sight.
 */
export function viewMatrix(eye: Vec3, target: Vec3, up: Vec3 = [0, 1, 0], roll = 0): Mat4 {
  const back = unit(sub(eye, target))
  let side = cross(up, back)
  if (Math.hypot(...side) < 1e-9) side = cross([0, 0, -1], back)
  const right = unit(side)
  const top = cross(back, right)
  // the camera's world matrix: its axes as columns, then its place
  let world: Mat4 = [...right, 0, ...top, 0, ...back, 0, ...eye, 1]
  if (roll) world = mul(world, rotation(2, roll))
  return invertAffine(world)
}

/** the focal length in px of a frame `height` px high seen with a vertical fov in degrees */
export const focalPx = (height: number, fov: number) => height / (2 * Math.tan((fov / 2) * RAD))

/**
 * A frame-sized plane (CSS px, `transform-origin` its centre) placed by `plane` in the world
 * and seen through `view`, in a box whose `perspective` is `focalPx(height, fov)` with its
 * origin at the centre: the CSS transform, and the plane's centre's depth in front of the
 * camera (units; negative: behind it). `k` is CSS px a world unit; a plane of scale 1 is the
 * frame's size in units (`width / k` × `height / k`).
 */
export function planeCss(
  view: Mat4,
  plane: Mat4,
  frame: { height: number },
  fov: number,
  k: number,
): { transform: string; depth: number } {
  const p = focalPx(frame.height, fov)
  // CSS px → world units (y flipped), placed, seen, back to CSS px, the camera's eye at z = p
  const toWorld = scale([1 / k, -1 / k, 1 / k])
  const toCss = mul(translate([0, 0, p]), scale([k, -k, k]))
  const m = mul(toCss, mul(view, mul(plane, toWorld)))
  const depth = -(
    view[2]! * plane[12]! +
    view[6]! * plane[13]! +
    view[10]! * plane[14]! +
    view[14]!
  )
  return { transform: cssMatrix3d(m), depth }
}

const round = (v: number) => Math.round(v * 1e6) / 1e6 || 0

/** a matrix as CSS; the identity as `none` */
export function cssMatrix3d(m: Mat4): string {
  const r = m.map(round)
  if (r.every((v, i) => v === IDENTITY[i])) return 'none'
  return `matrix3d(${r.join(',')})`
}
