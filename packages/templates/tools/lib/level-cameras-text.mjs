// SPDX-License-Identifier: MIT
// Scenery stays level, in a template's JSON text (docs/spec/motion/checker.md): each matched
// motion's `kf` is set at its own path, so every other byte stays and another element with the
// same keyframes text keeps it.
import { tiltedCameras } from './level-cameras.mjs'
import { setAt } from './json-text-edit.mjs'

/** the text with every tilted camera and scenery motion levelled; the ids of the groups changed */
export function levelCamerasText(text) {
  const hits = tiltedCameras(JSON.parse(text))
  let out = text
  for (const [, a, fixed, path] of hits)
    out = setAt(out, path, typeof a.params.kf === 'string' ? JSON.stringify(fixed) : fixed)
  return { text: out, ids: hits.map(([el]) => el.id) }
}
