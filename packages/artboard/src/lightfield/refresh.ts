// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing a light field's stale poster again (docs/spec/video.md, 14, Picture), as a 3D
 * model's (model3d/refresh.ts): the new poster goes into the document without an undo step,
 * on whichever page holds the element, and only while the element still has the field and
 * size it was drawn for. Loaded on use by LightFieldBody on the editing canvas.
 */
import { canvasHost } from '../components/canvas/host'
import { findElement } from '../utils/pages'
import type { LightFieldElement } from '../types'
import { isPosterStale, posterKey, renderPoster, type PaintPoster } from './poster'

const pending = new Set<string>()

/** Draw `el`'s poster again; a drawing already under way for the same key is not repeated. */
export async function refreshPoster(el: LightFieldElement, paint?: PaintPoster): Promise<void> {
  const job = `${el.id}|${posterKey(el)}`
  if (pending.has(job)) return
  pending.add(job)
  try {
    const { poster, posterOf } = await renderPoster(el, paint)
    canvasHost.mapDocument(
      (doc) => {
        for (const page of doc.pages) {
          const target = findElement(page, el.id)
          if (target?.type !== 'lightfield') continue
          if (posterKey(target) !== posterOf) return
          target.poster = poster
          target.posterOf = posterOf
          return
        }
      },
      { noHistory: true },
    )
  } catch {
    // no 2D canvas: the element keeps drawing its still moment itself
  } finally {
    pending.delete(job)
  }
}

/** Draw `el`'s poster again when it is missing or drawn for another field or size. */
export function refreshIfStale(el: LightFieldElement, paint?: PaintPoster): Promise<void> {
  return isPosterStale(el) ? refreshPoster(el, paint) : Promise.resolve()
}
