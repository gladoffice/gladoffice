// SPDX-License-Identifier: Apache-2.0
// `takeOut` off the page's thread: one job, ended when it is done or cancelled
// (@gladoffice/platform/worker-task).
import type { Pixels } from '@gladoffice/image-editor/pixels'
import { wholePercents } from '@gladoffice/platform/worker-task'
import { takeOut, type Candidate } from './take-out'

self.onmessage = ({ data }: MessageEvent<{ picture: Pixels; lines: Candidate[] }>) => {
  try {
    const progress = wholePercents((share) => self.postMessage({ progress: share }))
    self.postMessage(takeOut(data.picture, data.lines, progress))
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
