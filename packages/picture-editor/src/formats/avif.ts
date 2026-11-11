// SPDX-License-Identifier: Apache-2.0
// AVIF out (docs/spec/picture-editor.md, Formats): the encoder and its WebAssembly load in a
// worker the first time an AVIF saves.
import type { Pixels } from '../pixels'

export function encodeAvif(p: Pixels): Promise<Uint8Array> {
  const worker = new Worker(new URL('./avif.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<Uint8Array>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<{ bytes?: Uint8Array; error?: string }>) => {
      if (event.data.bytes) resolve(event.data.bytes)
      else reject(new Error(event.data.error ?? 'AVIF encoding failed'))
    }
    worker.onerror = (event) => reject(new Error(event.message || 'AVIF encoding failed'))
    worker.postMessage(p)
  }).finally(() => worker.terminate())
}
