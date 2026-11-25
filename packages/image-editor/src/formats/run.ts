// SPDX-License-Identifier: Apache-2.0
// The page's side of formats.worker.ts: one worker, started on the first request and kept.
// Pixels come back transferred (docs/spec/image-editor.md, Off the page).
import type { FormatReply, FormatRequest } from './formats.worker'

let worker: Worker | null = null
let next = 1
const waiting = new Map<number, { resolve(reply: FormatReply): void; reject(error: Error): void }>()

/** `transfer`: buffers (and a bitmap) the request hands over instead of copying */
export function runFormat<T extends FormatReply>(request: FormatRequest, transfer: Transferable[] = []): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('./formats.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<{ id: number; reply?: FormatReply; error?: string }>) => {
      const done = waiting.get(event.data.id)
      waiting.delete(event.data.id)
      if (event.data.reply) done?.resolve(event.data.reply)
      else done?.reject(new Error(event.data.error ?? 'the picture format failed'))
    }
    worker.onerror = (event) => {
      for (const done of waiting.values()) done.reject(new Error(event.message || 'the picture format failed'))
      waiting.clear()
      worker?.terminate()
      worker = null
    }
  }
  const id = next++
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (reply: FormatReply) => void, reject })
    worker!.postMessage({ id, request }, transfer)
  })
}
