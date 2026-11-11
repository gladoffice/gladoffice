// SPDX-License-Identifier: Apache-2.0
// Encodes AVIF off the page (docs/spec/picture-editor.md, Formats): a large picture takes
// seconds.
import { avifBytes } from './avif-encode'
import type { Pixels } from '../pixels'

self.onmessage = async (event: MessageEvent<Pixels>) => {
  try {
    const bytes = await avifBytes(event.data)
    self.postMessage({ bytes }, { transfer: [bytes.buffer] })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
