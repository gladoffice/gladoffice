// SPDX-License-Identifier: Apache-2.0
// A living picture at rest (docs/spec/living-photo.md, 3.2): the frame at its step's
// `still` offset, drawn once by the runtime into a JPEG. The editor's canvas, thumbnails,
// the page strip and every DOM capture (PNG, JPEG, PDF, print) show it over the photo; until
// it is ready, or without WebGL, the photo shows. Cached by photo, Living Photo, still and
// size.
import type { CanvasElement, ImageElement, Page } from '../types'
import { elementLivingPlan, isLiving } from './living'
import { loadLivingRuntime } from './living-runtime'

/** the most stills kept (each a JPEG data URL) */
const KEEP = 32
const cache = new Map<string, Promise<string | null>>()
const done = new Map<string, string | null>()

/** the still's size: the box at 2× (thumbnails and PNG at scale 2 stay sharp), long side ≤ 2048 */
function stillSize(el: ImageElement): [number, number] {
  const k = Math.min(2, 2048 / Math.max(1, el.width, el.height))
  return [Math.max(1, Math.round(el.width * k)), Math.max(1, Math.round(el.height * k))]
}

function keyOf(el: ImageElement): string {
  const [w, h] = stillSize(el)
  const plan = elementLivingPlan(el)
  return `${w}x${h}|${JSON.stringify({ ...plan, r: undefined })}`
}

/** the still if it is ready: a data URL, null (no WebGL), undefined (not drawn yet) */
export function livingStillNow(el: CanvasElement): string | null | undefined {
  if (!isLiving(el)) return null
  return done.get(keyOf(el))
}

/** the still of a living picture; null when it is not living or WebGL is missing */
export function livingStill(el: CanvasElement): Promise<string | null> {
  if (!isLiving(el)) return Promise.resolve(null)
  const key = keyOf(el)
  let p = cache.get(key)
  if (!p) {
    const [w, h] = stillSize(el)
    const plan = elementLivingPlan(el)
    p = loadLivingRuntime()
      .then((rt) => (rt ? rt.still(plan, w, h) : null))
      .catch(() => null)
      .then((url) => {
        done.set(key, url)
        return url
      })
    cache.set(key, p)
    // the oldest go first
    for (const k of cache.keys()) {
      if (cache.size <= KEEP) break
      cache.delete(k)
      done.delete(k)
    }
  }
  return p
}

/** every living picture of the elements, groups included */
function livingIn(els: readonly CanvasElement[], out: ImageElement[] = []): ImageElement[] {
  for (const el of els)
    if (el.type === 'group') livingIn(el.children, out)
    else if (isLiving(el)) out.push(el)
  return out
}

/**
 * The stills of a page's living pictures, drawn before a DOM capture mounts it
 * (rasterize.ts), so the page shows them at once and the capture waits for them as for
 * any picture.
 */
export async function livingStills(page: Page): Promise<void> {
  const els = livingIn(page.elements)
  if (els.length) await Promise.all(els.map(livingStill))
}
