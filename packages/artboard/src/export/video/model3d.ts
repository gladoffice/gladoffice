// SPDX-License-Identifier: Apache-2.0
// A 3D clip in a video's export (docs/spec/video.md, 12; scene3d.md, Phase 2: 3D in the
// other editors › Video): which 3D models move, the seconds on a clip's clock, and its
// frames drawn by core's `./embed/clip` (three.js, imported here only when a page has one).
import { glbBytes, modelMoves } from '../../model3d/moves'
import type { Model3dElement } from '../../types'

/** what the frame loop opens a 3D clip with: the element's view and its pixels */
export interface Model3dClip {
  camera: Model3dElement['camera']
  matrix?: number[]
  turn?: number
  width: number
  height: number
}

/** a 3D clip's frames by its seconds, or none when it cannot open (its poster shows) */
interface ModelReader {
  frame(seconds: number): Promise<(CanvasImageSource & { width: number; height: number }) | null>
  close(): void
}

/** each element's GLB decoded once per export: split asks whether it moves, layers sends it */
const decoded = new WeakMap<Model3dElement, { src: string; bytes: Uint8Array | null }>()

/** the element's GLB bytes, decoded from its data URL once while its source stays */
export function modelBytes(el: Model3dElement): Uint8Array | null {
  const hit = decoded.get(el)
  if (hit?.src === el.src) return hit.bytes
  const bytes = glbBytes(el.src)
  decoded.set(el, { src: el.src, bytes })
  return bytes
}

/** whether a 3D model plays as a clip: its GLB has animations or its camera turns */
export function movingModel(el: Model3dElement): boolean {
  const bytes = modelBytes(el)
  return !!bytes && modelMoves(bytes, el.turn)
}

/** the element's view at `scale` output px per page px (at most 4096 a side) */
export function model3dClip(el: Model3dElement, scale: number): Model3dClip {
  const w = Math.max(1, el.width * scale)
  const h = Math.max(1, el.height * scale)
  const down = Math.min(1, 4096 / Math.max(w, h))
  return {
    camera: el.camera,
    ...(el.matrix ? { matrix: el.matrix } : {}),
    ...(el.turn ? { turn: el.turn } : {}),
    width: Math.round(w * down),
    height: Math.round(h * down),
  }
}

/** a 3D clip's frames from its GLB; null when it cannot open (no WebGL, a bad model) */
export async function model3dReader(blob: Blob, view: Model3dClip): Promise<ModelReader | null> {
  try {
    const { openModelClip } = await import('@gladoffice/scene3d-core/embed/clip')
    const clip = await openModelClip({ glb: new Uint8Array(await blob.arrayBuffer()), ...view })
    return {
      frame: async (seconds) => clip.frame(seconds),
      close: () => clip.dispose(),
    }
  } catch {
    return null
  }
}
