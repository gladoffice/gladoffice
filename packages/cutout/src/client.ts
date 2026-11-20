// SPDX-License-Identifier: Apache-2.0
/**
 * The page's side of the one-click cut-out (docs/spec/editors.md, Remove Background): one
 * worker for the page, started on first use, asked for a picture's alpha mask. The model
 * lives in the build's versioned folder (`cutout/<hash>/`) and the runtime in the build's one
 * runtime folder (`ort/<hash>/`, `@gladoffice/heavy-files`), which the service worker keeps
 * once used (docs/spec/architecture.md, Heavy files on use).
 */
import type { Pixels } from './colour'
import { MODEL_FILE, type CutReply, type CutRequest } from './protocol'

/** the folder's absolute URL, ending in `/` */
function folder(): string {
  return new URL(import.meta.env.GLADOFFICE_CUTOUT || 'cutout/dev/', document.baseURI).href
}
/** the runtime's folder's absolute URL, ending in `/` */
const ortFolder = () => new URL(import.meta.env.GLADOFFICE_ORT || 'ort/dev/', document.baseURI).href

let worker: Worker | null = null
let next = 0
const waiting = new Map<
  number,
  {
    resolve(mask: Uint8ClampedArray): void
    reject(error: Error): void
    progress?(loaded: number, total: number): void
  }
>()

function start(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'cutout' })
  worker.onmessage = (event: MessageEvent<CutReply>) => {
    const reply = event.data
    const job = waiting.get(reply.id)
    if (!job) return
    if (reply.type === 'progress') return job.progress?.(reply.loaded, reply.total)
    waiting.delete(reply.id)
    if (reply.type === 'mask') job.resolve(reply.mask)
    else job.reject(new Error(reply.message))
  }
  worker.onerror = (event) => {
    for (const job of waiting.values())
      job.reject(new Error(event.message || 'cutout worker failed'))
    waiting.clear()
    worker?.terminate()
    worker = null
  }
  return worker
}

/**
 * the subject's alpha mask (0–255 a pixel) for the picture. Aborting `signal` rejects with
 * its reason (a cancellation) and stops the model: the worker is terminated when no other
 * request waits, and the next request starts a new one.
 */
export function findSubject(
  pixels: Pixels,
  progress?: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<Uint8ClampedArray> {
  if (signal?.aborted) return Promise.reject(signal.reason)
  const id = ++next
  return new Promise((resolve, reject) => {
    const settle =
      <T>(done: (value: T) => void) =>
      (value: T) => {
        signal?.removeEventListener('abort', onAbort)
        done(value)
      }
    const onAbort = () => {
      waiting.delete(id)
      if (!waiting.size) {
        worker?.terminate()
        worker = null
      }
      reject(signal!.reason)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    waiting.set(id, { resolve: settle(resolve), reject: settle(reject), progress })
    const request: CutRequest = {
      type: 'cut',
      id,
      folder: folder(),
      ort: ortFolder(),
      width: pixels.width,
      height: pixels.height,
      data: new Uint8ClampedArray(pixels.data),
    }
    start().postMessage(request, [request.data.buffer])
  })
}

/** whether the model was already stored for offline use (the first use downloads it) */
export async function isStored(): Promise<boolean> {
  try {
    return Boolean(await globalThis.caches?.match(folder() + MODEL_FILE))
  } catch {
    return false
  }
}
