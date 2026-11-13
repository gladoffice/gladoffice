// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D model in a `.glad` file (docs/spec/scene3d-embed.md, Files): the reader's gate and
 * its clean-up of the optional fields.
 */
import type { Model3dCamera, Model3dElement } from '../types'
import { GLB_DATA_URL } from './glb-url'

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const vec3 = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every(finite)
const POSTER = /^data:image\/(png|jpeg|webp);base64,/
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * A camera within its ranges, as core's `clampCamera` (`@gladoffice/scene3d-core/embed`;
 * model3d.test.ts checks they agree). Repeated here because reading a `.glad` file is on
 * every Design and Slides first open, which loads nothing of core (scene3d-embed.md,
 * Budgets).
 */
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
 * Whether a GLB data URL's glTF JSON names a buffer or picture by an address (anything
 * but a `data:` URL): three.js would fetch it wherever the model shows, an exported
 * website included. Reads only the JSON chunk at the start of the GLB.
 */
export function glbLoadsOutside(src: string): boolean {
  const b64 = src.slice(src.indexOf(',') + 1)
  try {
    const head = Uint8Array.from(atob(b64.slice(0, 28)), (c) => c.charCodeAt(0))
    const length = new DataView(head.buffer).getUint32(12, true)
    const json = Uint8Array.from(atob(b64.slice(0, Math.ceil((20 + length) / 3) * 4)), (c) =>
      c.charCodeAt(0),
    ).subarray(20, 20 + length)
    const gltf = JSON.parse(new TextDecoder().decode(json)) as {
      buffers?: { uri?: unknown }[]
      images?: { uri?: unknown }[]
    }
    return [...(gltf.buffers ?? []), ...(gltf.images ?? [])].some(
      (x) => x?.uri !== undefined && !(typeof x.uri === 'string' && /^data:/i.test(x.uri)),
    )
  } catch {
    // not a GLB JSON chunk: nothing here names an address, and the model fails to load
    return false
  }
}

/** why a 3D model cannot be read, or null when it can */
export function model3dProblem(e: Record<string, unknown>): string | null {
  if (typeof e.src !== 'string' || !GLB_DATA_URL.test(e.src) || glbLoadsOutside(e.src))
    return 'holds no GLB, or one that names a file outside it; a design file carries its own 3D models and never loads a remote address'
  const c = e.camera as Record<string, unknown> | null
  if (
    !c ||
    typeof c !== 'object' ||
    !finite(c.azimuth) ||
    !finite(c.elevation) ||
    !finite(c.distance) ||
    !finite(c.fov) ||
    !vec3(c.target)
  )
    return 'has no readable camera'
  return null
}

/** the optional fields well-formed or gone, the camera within its ranges */
export function sanitizeModel3d(el: Model3dElement): void {
  const { azimuth, elevation, distance, fov, target } = el.camera
  el.camera = clampCamera({ azimuth, elevation, distance, fov, target: [...target] })
  const b = el.bounds as Partial<Model3dElement['bounds']> | undefined
  if (!b || !vec3(b.center) || !finite(b.radius) || b.radius <= 0)
    el.bounds = { center: [0, 0, 0], radius: 1 }
  else el.bounds = { center: [...b.center], radius: b.radius }
  if (typeof el.poster !== 'string' || !POSTER.test(el.poster)) {
    delete el.poster
    delete el.posterOf
  }
  if (el.posterOf !== undefined && typeof el.posterOf !== 'string') delete el.posterOf
  if (
    el.matrix !== undefined &&
    !(Array.isArray(el.matrix) && el.matrix.length === 16 && el.matrix.every(finite))
  )
    delete el.matrix
  if (el.pptx !== undefined && !(el.pptx && typeof el.pptx === 'object' && !Array.isArray(el.pptx)))
    delete el.pptx
  if (el.interactive !== true) delete el.interactive
  if (el.autoRotate !== true) delete el.autoRotate
  // a video's 3D clip (scene3d.md, Video): within ±360 degrees a second, 0 dropped
  if (finite(el.turn) && el.turn !== 0) el.turn = clamp(el.turn, -360, 360)
  else delete el.turn
}
