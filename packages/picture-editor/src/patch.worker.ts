// SPDX-License-Identifier: Apache-2.0
// The patch tool's worker (docs/spec/picture-editor.md, Tools › Patch), started on first use.
import { inpaint, type Picture } from './patchmatch'

export interface PatchRequest {
  id: number
  picture: Picture
  hole: Uint8Array
}

self.onmessage = (event: MessageEvent<PatchRequest>) => {
  const { id, picture, hole } = event.data
  try {
    inpaint(picture, hole)
    self.postMessage({ id, data: picture.data }, { transfer: [picture.data.buffer] })
  } catch (error) {
    self.postMessage({ id, error: String(error) })
  }
}
