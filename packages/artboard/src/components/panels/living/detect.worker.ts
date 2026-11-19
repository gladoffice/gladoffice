// SPDX-License-Identifier: Apache-2.0
// Detect off the page (docs/spec/living-photo.md, 4.3): the photo's pixels in, the Detection
// out (its masks transferred), or `{ error }`. One job per worker (runWorkerTask).
import { detect } from '@gladoffice/living-photo/analyse'

const scope = self as unknown as {
  postMessage(message: unknown, transfer?: Transferable[]): void
  onmessage:
    ((event: MessageEvent<{ w: number; h: number; data: Uint8ClampedArray }>) => void) | null
}

scope.onmessage = (event) => {
  try {
    const { w, h, data } = event.data
    const found = detect(data, w, h)
    scope.postMessage(found, [found.masks.water.buffer, found.masks.sky.buffer])
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}
