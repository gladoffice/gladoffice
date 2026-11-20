// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D model's poster (docs/spec/scene3d-embed.md, The element): a transparent PNG of the
 * model from its camera, at twice the frame's size. The drawing function is an option, so
 * tests inject one (jsdom has no WebGL); the default loads `draw.ts` (three.js and core's
 * `./io` and `./render`) on first use. Posters are cached by model and view for the session.
 */
import { toBase64 } from '@gladoffice/platform/base64'
import type { Model3dElement } from '../types'
import { posterSize, type DrawPoster } from '@gladoffice/scene3d-core/embed'
import { posterKey } from './camera'
import { glbBytes } from '@gladoffice/scene3d-core/embed'

export type { DrawPoster } from '@gladoffice/scene3d-core/embed'

const drawLazily: DrawPoster = (request) => import('@gladoffice/scene3d-core/embed/draw').then((m) => m.drawPoster(request))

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
