// SPDX-License-Identifier: Apache-2.0
// The patch worker (docs/spec/picture-editor.md, Tools › Content-aware fill), started on first use.
import { inpaint, type Picture } from './patchmatch'

export interface PatchRequest {
  id: number
  picture: Picture
  hole: Uint8Array
}

self.onmessage = (event: MessageEvent<PatchRequest>) => {
  const { id, picture, hole } = event.data
  try {
    inpaint(picture, hole, 1, (level, levels) => self.postMessage({ id, progress: [level, levels] }))
    self.postMessage({ id, data: picture.data }, { transfer: [picture.data.buffer] })
  } catch (error) {
    self.postMessage({ id, error: String(error) })
  }
}
