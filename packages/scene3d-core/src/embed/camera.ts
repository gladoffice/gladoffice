// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D model on a page (docs/spec/scene3d-embed.md, The element; docs/spec/docs-model3d.md):
 * its orbit camera, the framing of its bounds and the key of its poster. Plain numbers, no
 * three.js: Design, Slides, Docs, the ops and the CLI use them eagerly and in Node.
 */

type Vec3 = [number, number, number]

/** An orbit camera around `target`, +Y up. */
export interface Model3dCamera {
  /** degrees about +Y; 0 looks from +Z (the front), 90 from +X (the right) */
  azimuth: number
  /** degrees above the horizon, -89 to 89 */
  elevation: number
  /** metres from the target, > 0 */
  distance: number
  /** vertical field of view, degrees, 5 to 120 */
  fov: number
  /** the point looked at, metres */
  target: Vec3
}

/** a model's bounding sphere, metres */
export interface Model3dBounds {
  center: Vec3
  radius: number
}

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
const DEFAULT_FOV = 45
export const MODEL3D_MIME = 'model/gltf-binary'
/** a GLB as a data URL */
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

/** a 3D clip's turn: degrees a second about the target, at most this either way */
export const TURN_MAX = 360

/** `turn` within -360..360; 0 for anything that is not a finite number */
export const clampTurn = (turn: unknown): number =>
  typeof turn === 'number' && Number.isFinite(turn) ? clamp(turn, -TURN_MAX, TURN_MAX) : 0

/**
 * A 3D clip's camera `seconds` into its clock (docs/spec/scene3d.md, Phase 2: 3D in the
 * other editors › Video): the element's camera turned by `turn` degrees a second about its
 * target.
 */
export function turnedCamera(camera: Model3dCamera, turn: number | undefined, seconds: number) {
  const by = clampTurn(turn) * (Number.isFinite(seconds) ? seconds : 0)
  return by ? clampCamera({ ...camera, azimuth: camera.azimuth + by }) : clampCamera(camera)
}

/**
 * The camera that frames a bounding sphere from a view in a frame of `aspect` (width /
 * height): the sphere fits the narrower of the two fields of view, with a tenth to spare.
 */
export function fitCamera(
  bounds: Model3dBounds,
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
export function posterKeyOf(camera: Model3dCamera, aspect: number): string {
  const c = camera
  return [c.azimuth, c.elevation, c.distance, c.fov, ...c.target, aspect > 0 ? aspect : 1]
    .map(r3)
    .join(',')
}

/** a poster's pixels: the frame times two, 16 to 2048 on each side, the aspect kept */
export function posterSize(frame: { width: number; height: number }): {
  width: number
  height: number
} {
  const w = Math.max(1, frame.width) * 2
  const h = Math.max(1, frame.height) * 2
  const down = Math.min(1, 2048 / Math.max(w, h))
  return {
    width: Math.min(2048, Math.max(16, Math.round(w * down))),
    height: Math.min(2048, Math.max(16, Math.round(h * down))),
  }
}

/** what a poster is drawn from */
export interface PosterRequest {
  glb: Uint8Array
  camera: Model3dCamera
  /** 16 numbers, column-major: the GLB's coordinates to the scene */
  matrix?: number[]
  /** pixels */
  width: number
  height: number
}

/** draws a poster: PNG bytes */
export type DrawPoster = (request: PosterRequest) => Promise<Uint8Array>
