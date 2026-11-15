// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing a stale poster again (docs/spec/scene3d-embed.md, The element): the new poster
 * goes into the document without an undo step, on whichever page holds the element, and
 * only while the element still shows the model and the view it was drawn for.
 */
import { canvasHost } from '../components/canvas/host'
import { findElement } from '../utils/pages'
import type { Model3dElement } from '../types'
import { isPosterStale, posterKey } from './camera'
import { renderPoster, type DrawPoster } from './poster'

const pending = new Set<string>()

/** Draw `el`'s poster again; a drawing already under way for the same view is not repeated. */
export async function refreshPoster(el: Model3dElement, draw?: DrawPoster): Promise<void> {
  const job = `${el.id}|${posterKey(el)}`
  if (pending.has(job)) return
  pending.add(job)
  try {
    const { poster, posterOf } = await renderPoster(el, draw ? { draw } : {})
    canvasHost.mapDocument(
      (doc) => {
        for (const page of doc.pages) {
          const target = findElement(page, el.id)
          if (target?.type !== 'model3d') continue
          if (target.src !== el.src || posterKey(target) !== posterOf) return
          target.poster = poster
          target.posterOf = posterOf
          return
        }
      },
      { noHistory: true },
    )
  } catch {
    // no WebGL, or a model core cannot read: the element keeps its poster or its stand-in
  } finally {
    pending.delete(job)
  }
}

/** Draw `el`'s poster again when it is missing or drawn for another view. */
export function refreshIfStale(el: Model3dElement, draw?: DrawPoster): Promise<void> {
  return isPosterStale(el) ? refreshPoster(el, draw) : Promise.resolve()
}
