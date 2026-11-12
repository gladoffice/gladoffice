// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D model's poster (docs/spec/scene3d-embed.md, The element): a transparent PNG of the
 * model from its camera, at twice the frame's size. The drawing function is an option, so
 * tests inject one (jsdom has no WebGL); the default loads `draw.ts` (three.js and core's
 * `./io` and `./render`) on first use. Posters are cached by model and view for the session.
 */
import { toBase64 } from '@gladoffice/platform/base64'
import type { Model3dCamera, Model3dElement } from '../types'
import { posterKey } from './camera'
import { glbBytes } from './glb'

export interface PosterRequest {
  glb: Uint8Array
  camera: Model3dCamera
  matrix?: number[]
  /** pixels */
  width: number
  height: number
}

/** draws a poster: PNG bytes */
export type DrawPoster = (request: PosterRequest) => Promise<Uint8Array>

const drawLazily: DrawPoster = (request) => import('./draw').then((m) => m.drawPoster(request))

/** the poster's pixels: the frame times two, 16 to 2048 on each side, the aspect kept */
export function posterSize(el: Pick<Model3dElement, 'width' | 'height'>): {
  width: number
  height: number
} {
  const w = Math.max(1, el.width) * 2
  const h = Math.max(1, el.height) * 2
  const down = Math.min(1, 2048 / Math.max(w, h))
  return {
    width: Math.min(2048, Math.max(16, Math.round(w * down))),
    height: Math.min(2048, Math.max(16, Math.round(h * down))),
  }
}

/** a model's identity for the cache: its length and its last bytes (it is never searched) */
const modelKey = (el: Model3dElement) =>
  `${el.src.length}:${el.src.slice(-64)}:${el.matrix?.join(',') ?? ''}`

const cache = new Map<string, string>()
const CACHE_SIZE = 32

/** The poster of `el` as it is now: its data URL and the key it was drawn for. */
export async function renderPoster(
  el: Model3dElement,
  { draw = drawLazily }: { draw?: DrawPoster } = {},
): Promise<{ poster: string; posterOf: string }> {
  const posterOf = posterKey(el)
  const key = `${modelKey(el)}|${posterOf}`
  const hit = cache.get(key)
  if (hit) return { poster: hit, posterOf }
  const glb = glbBytes(el.src)
  if (!glb) throw new Error('The 3D model is not a GLB.')
  const png = await draw({
    glb,
    camera: el.camera,
    ...(el.matrix ? { matrix: el.matrix } : {}),
    ...posterSize(el),
  })
  const poster = `data:image/png;base64,${toBase64(png)}`
  cache.set(key, poster)
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  return { poster, posterOf }
}

/** empties the session's poster cache (tests) */
export const clearPosterCache = () => cache.clear()
