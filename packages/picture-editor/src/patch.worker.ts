// SPDX-License-Identifier: Apache-2.0
// The patch worker (docs/spec/picture-editor.md, Tools › Content-aware fill, Patch): one
// fill or Patch blend each, terminated when it is done or cancelled
// (@gladoffice/platform/worker-task).
import { wholePercents } from '@gladoffice/platform/worker-task'
import { patchFrom } from './clone'
import { inpaint, type Picture } from './patchmatch'

export interface PatchRequest {
  picture: Picture
  /** the hole to fill; with `shift`, the Patch tool's selection (0–255) */
  hole: Uint8Array
  /** the Patch tool: the selection takes the texture this far away, blended at its edge */
  shift?: [number, number]
}

self.onmessage = (event: MessageEvent<PatchRequest>) => {
  const { picture, hole, shift } = event.data
  try {
    // the share done, as whole percents
    const progress = wholePercents((share) => self.postMessage({ progress: share }))
    if (shift) patchFrom(picture, hole, shift[0], shift[1], progress)
    else inpaint(picture, hole, 1, progress)
    self.postMessage({ data: picture.data }, { transfer: [picture.data.buffer] })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
