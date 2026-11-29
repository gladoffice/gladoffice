// SPDX-License-Identifier: Apache-2.0
// Small stills of a fly-through for Fly-through mode's chooser and ribbon (docs/spec/fly-through.md, 4.1),
// cached per fly-through object: an edit makes a new fly-through object, so its stills are drawn again.
import { loadFlyThroughKindWithArt as loadFlyThroughKind } from '../../fly-through/load-art'
import { slidesOf } from '../../fly-through/slides'
import type { Track } from '../../fly-through/track'
import type { FlyThrough } from '../../types-fly-through'

const cache = new WeakMap<FlyThrough, Map<string, Promise<string>>>()

/** the still of `fly-through` at driver `t`, `size` in CSS px; '' when the kind cannot draw it */
export function flyThroughStill(
  flyThrough: FlyThrough,
  track: Track,
  t: number,
  size: { width: number; height: number },
): Promise<string> {
  let stills = cache.get(flyThrough)
  if (!stills) cache.set(flyThrough, (stills = new Map()))
  const key = `${t}:${size.width}x${size.height}`
  let still = stills.get(key)
  if (!still) {
    const drawing =
      slidesOf(flyThrough) === 'canvas'
        ? import('../../fly-through/still').then(({ drawStill }) =>
            drawStill({ flyThrough, stops: track.stops, t, mode: 'still' }, size, track),
          )
        : loadFlyThroughKind(flyThrough.kind).then((kind) => kind.still(flyThrough, track, t, size))
    still = drawing.catch(() => '')
    stills.set(key, still)
  }
  return still
}

/** load the still when `node` first comes into view (at once without IntersectionObserver) */
export function whenShown(node: Element, show: () => void): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    show()
    return () => {}
  }
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return
    seen.disconnect()
    show()
  })
  seen.observe(node)
  return () => seen.disconnect()
}
