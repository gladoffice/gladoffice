// SPDX-License-Identifier: Apache-2.0
// PowerPoint 3D model camera and transform as three.js values (docs/spec/pptx-3d.md,
// Camera mapping). Plain numbers, no three.js import: a caller passes them to
// PerspectiveCamera / OrthographicCamera and Matrix4.fromArray.
import { orbitOf, type Model3dCamera as OrbitCamera } from '../embed/camera'
import type { Model3dCamera, Model3dTransform, Ratio, Vec3 } from './model3d'

/** 1 m in EMU (360,000 EMU per cm, ISO/IEC 29500-1, ST_Coordinate). */
export const EMU_PER_METER = 36_000_000
/** DrawingML angles are in 60,000ths of a degree. */
export const ANGLE_PER_DEGREE = 60_000
/**
 * The order the three rotations apply in, as a three.js Euler order. Unverified
 * (docs/spec/pptx-3d.md): x first, then y, then z, about the fixed axes.
 */
export const ROTATION_ORDER = 'ZYX' as const

/** A three.js camera's settings in metres and degrees. */
export interface ThreeCameraSettings {
  type: 'perspective' | 'orthographic'
  position: Vec3
  /** unit length */
  up: Vec3
  /** the point the camera looks at (OrbitControls.target, camera.lookAt) */
  target: Vec3
  /** perspective: vertical field of view in degrees */
  fov?: number
  /** orthographic: the visible height in metres (top - bottom) */
  height?: number
  /** width / height of the frame */
  aspect: number
}

const m = (v: number) => v / EMU_PER_METER
const emu = (v: number) => Math.round(v * EMU_PER_METER)
const ratio = (r: Ratio | undefined, fallback = 1) => (r && r.d ? r.n / r.d : fallback)

/** The am3d camera of a frame `cx` × `cy` EMU as three.js camera settings. */
export function am3dCameraToThree(
  camera: Model3dCamera,
  frame: { cx: number; cy: number },
): ThreeCameraSettings {
  const len = Math.hypot(...camera.up) || 1
  const out: ThreeCameraSettings = {
    type: camera.projection.type,
    position: camera.pos.map(m) as Vec3,
    up: camera.up.map((v) => v / len) as Vec3,
    target: camera.lookAt.map(m) as Vec3,
    aspect: frame.cy ? frame.cx / frame.cy : 1,
  }
  if (camera.projection.type === 'perspective') out.fov = camera.projection.fov / ANGLE_PER_DEGREE
  // unverified: sz is "the size of one unit object relative to the viewport height",
  // read here as 1 m covering n/d of the height
  else out.height = 1 / ratio(camera.projection.size)
  return out
}

/** three.js camera settings back as an am3d camera (the up vector 1 m long, as PowerPoint writes it). */
export function threeCameraToAm3d(cam: ThreeCameraSettings): Model3dCamera {
  const len = Math.hypot(...cam.up) || 1
  return {
    pos: cam.position.map(emu) as Vec3,
    up: cam.up.map((v) => Math.round((v / len) * EMU_PER_METER)) as Vec3,
    lookAt: cam.target.map(emu) as Vec3,
    projection:
      cam.type === 'perspective'
        ? { type: 'perspective', fov: Math.round((cam.fov ?? 45) * ANGLE_PER_DEGREE) }
        : {
            type: 'orthographic',
            size: { n: Math.round(1_000_000 / (cam.height || 1)), d: 1_000_000 },
          },
  }
}

type Mat4 = number[]

/** Column-major 4×4 product a · b. */
function mul(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0)
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) out[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!
  return out
}
const translate = ([x, y, z]: Vec3): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]
const scale = ([x, y, z]: Vec3): Mat4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]
function rotation(axis: 0 | 1 | 2, deg: number): Mat4 {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  if (axis === 0) return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]
  if (axis === 1) return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
}

/**
 * The model matrix (column-major, for three.js Matrix4.fromArray) that takes the GLB's
 * coordinates (model units) to the am3d scene in metres: meterPerModelUnit, then
 * preTrans, scale, rotate and postTrans, in that order (MS-ODRAWXML 2.31.3.6).
 */
export function am3dModelMatrix(t: Model3dTransform): number[] {
  const unit = ratio(t.meterPerModelUnit)
  const s = t.scale ? (t.scale.map((r) => ratio(r)) as Vec3) : ([1, 1, 1] as Vec3)
  const [ax, ay, az] = (t.rot ?? [0, 0, 0]).map((a) => a / ANGLE_PER_DEGREE)
  const steps: Mat4[] = [
    scale([unit, unit, unit]),
    translate((t.preTrans ?? [0, 0, 0]).map(m) as Vec3),
    scale(s),
    rotation(0, ax!),
    rotation(1, ay!),
    rotation(2, az!),
    translate((t.postTrans ?? [0, 0, 0]).map(m) as Vec3),
  ]
  // each step applies after the ones before it
  return steps.reduce((acc, step) => mul(step, acc))
}

/** an am3d camera as an orbit camera (+Y up); an orthographic one as 45° showing the same height */
export function orbitOfAm3d(camera: Model3dCamera, frame: { cx: number; cy: number }): OrbitCamera {
  const three = am3dCameraToThree(camera, frame)
  if (three.type === 'perspective') return orbitOf(three.position, three.target, three.fov ?? 45)
  const d = three.position.map((v, k) => v - three.target[k]!) as Vec3
  const length = Math.hypot(...d) || 1
  const distance = (three.height ?? 1) / 2 / Math.tan((22.5 * Math.PI) / 180)
  const eye = three.target.map((v, k) => v + (d[k]! / length) * distance) as Vec3
  return orbitOf(eye, three.target, 45)
}
