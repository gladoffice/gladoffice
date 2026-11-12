// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D model element's camera and poster key (docs/spec/scene3d-embed.md, The element).
 * Plain numbers, no three.js: the ops, the `.glad` reader and PowerPoint use them in Node.
 */
import type { Model3dCamera, Model3dElement } from '../types'
import { uid } from '../utils/id'

type Vec3 = [number, number, number]

/** the named views: azimuth and elevation in degrees */
export const MODEL3D_VIEWS = {
  front: [0, 0],
  left: [-90, 0],
  top: [0, 89],
  // the 3D viewer's Reset view direction (1, 0.7, 1.2)
  threeQuarter: [40, 24],
} as const satisfies Record<string, readonly [number, number]>
export type Model3dView = keyof typeof MODEL3D_VIEWS

/** the field of view a framed camera takes (the 3D viewer's and PowerPoint's) */
export const DEFAULT_FOV = 45
export const MODEL3D_MIME = 'model/gltf-binary'
/** a GLB as the element keeps it */
export const GLB_DATA_URL = /^data:model\/gltf-binary;base64,/

const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** the eye of an orbit camera, metres */
export function orbitEye(camera: Model3dCamera): Vec3 {
  const a = rad(camera.azimuth)
  const e = rad(camera.elevation)
  const [x, y, z] = camera.target
  return [
    x + camera.distance * Math.cos(e) * Math.sin(a),
    y + camera.distance * Math.sin(e),
    z + camera.distance * Math.cos(e) * Math.cos(a),
  ]
}

/** the orbit camera of an eye looking at a target (+Y up) */
export function orbitOf(eye: Vec3, target: Vec3, fov: number): Model3dCamera {
  const d: Vec3 = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]
  const distance = Math.hypot(...d) || 1
  return clampCamera({
    azimuth: deg(Math.atan2(d[0], d[2])),
    elevation: deg(Math.asin(clamp(d[1] / distance, -1, 1))),
    distance,
    fov,
    target: [...target],
  })
}

/** a camera within its ranges: azimuth -180..180, elevation -89..89, fov 5..120 */
export function clampCamera(c: Model3dCamera): Model3dCamera {
  const azimuth = ((((c.azimuth + 180) % 360) + 360) % 360) - 180
  return {
    azimuth: Object.is(azimuth, -0) ? 0 : azimuth,
    elevation: clamp(c.elevation, -89, 89),
    distance: clamp(c.distance, 1e-4, 1e7),
    fov: clamp(c.fov, 5, 120),
    target: [...c.target],
  }
}

/**
 * The camera that frames a bounding sphere from a view in a frame of `aspect` (width /
 * height): the sphere fits the narrower of the two fields of view, with a tenth to spare.
 */
export function fitCamera(
  bounds: Model3dElement['bounds'],
  aspect: number,
  view: Model3dView = 'threeQuarter',
  fov = DEFAULT_FOV,
): Model3dCamera {
  const vertical = rad(fov)
  const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * (aspect > 0 ? aspect : 1))
  const half = Math.min(vertical, horizontal) / 2
  const [azimuth, elevation] = MODEL3D_VIEWS[view]
  return {
    azimuth,
    elevation,
    distance: ((bounds.radius > 0 ? bounds.radius : 1) / Math.sin(half)) * 1.1,
    fov,
    target: [...bounds.center],
  }
}

const r3 = (v: number) => Math.round(v * 1000) / 1000

/** the view a poster is drawn for: the camera and the frame's aspect, rounded */
export function posterKey(el: Pick<Model3dElement, 'camera' | 'width' | 'height'>): string {
  const c = el.camera
  return [
    c.azimuth,
    c.elevation,
    c.distance,
    c.fov,
    ...c.target,
    el.height > 0 ? el.width / el.height : 1,
  ]
    .map(r3)
    .join(',')
}

/** the poster is missing, or drawn for another view */
export const isPosterStale = (el: Model3dElement): boolean =>
  !el.poster || el.posterOf !== posterKey(el)

/** a new 3D model element, framed from three-quarter (its poster still to draw) */
export function createModel3d(opts: {
  src: string
  bounds: Model3dElement['bounds']
  x?: number
  y?: number
  width?: number
  height?: number
  view?: Model3dView
  poster?: string
  name?: string
}): Model3dElement {
  const width = opts.width ?? 640
  const height = opts.height ?? 480
  const el: Model3dElement = {
    id: uid(),
    type: 'model3d',
    src: opts.src,
    camera: fitCamera(opts.bounds, width / height, opts.view),
    bounds: { center: [...opts.bounds.center], radius: opts.bounds.radius },
    x: opts.x ?? 100,
    y: opts.y ?? 100,
    width,
    height,
    rotation: 0,
    opacity: 1,
    ...(opts.name ? { name: opts.name } : {}),
  }
  if (opts.poster) {
    el.poster = opts.poster
    el.posterOf = posterKey(el)
  }
  return el
}
