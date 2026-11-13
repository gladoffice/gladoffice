// SPDX-License-Identifier: Apache-2.0
// The patch worker (docs/spec/picture-editor.md, Tools › Content-aware fill): one fill each,
// terminated when it is done or cancelled (@gladoffice/platform/worker-task).
import { wholePercents } from '@gladoffice/platform/worker-task'
import { inpaint, type Picture } from './patchmatch'

export interface PatchRequest {
  picture: Picture
  hole: Uint8Array
}

self.onmessage = (event: MessageEvent<PatchRequest>) => {
  const { picture, hole } = event.data
  try {
    // the share done, as whole percents
    inpaint(picture, hole, 1, wholePercents((share) => self.postMessage({ progress: share })))
    self.postMessage({ data: picture.data }, { transfer: [picture.data.buffer] })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
