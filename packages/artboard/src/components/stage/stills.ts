// SPDX-License-Identifier: Apache-2.0
// Small stills of a stage for Stage mode's chooser and ribbon (docs/spec/slides-stage.md, 4.1),
// cached per stage object: an edit makes a new stage object, so its stills are drawn again.
import { loadStageKindWithArt as loadStageKind } from '../../stage/load-art'
import type { Track } from '../../stage/track'
import type { Stage } from '../../types-stage'

const cache = new WeakMap<Stage, Map<string, Promise<string>>>()

/** the still of `stage` at driver `t`, `size` in CSS px; '' when the kind cannot draw it */
export function stageStill(
  stage: Stage,
  track: Track,
  t: number,
  size: { width: number; height: number },
): Promise<string> {
  let stills = cache.get(stage)
  if (!stills) cache.set(stage, (stills = new Map()))
  const key = `${t}:${size.width}x${size.height}`
  let still = stills.get(key)
  if (!still) {
    still = loadStageKind(stage.kind)
      .then((kind) => kind.still(stage, track, t, size))
      .catch(() => '')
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
