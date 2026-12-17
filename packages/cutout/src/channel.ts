// SPDX-License-Identifier: Apache-2.0
/**
 * The page's one models worker (src/worker.ts), shared by the one-click cut-out and AI
 * Upscale & Enhance so the runtime is loaded once: started on first use, and ended after
 * two minutes with no request, so its models' memory goes with it (the next request starts a
 * new one). The models live in the build's versioned folder (`cutout/<hash>/`) and the
 * runtime in the build's one runtime folder (`ort/<hash>/`, `@gladoffice/heavy-files`), which
 * the service worker keeps once used (docs/spec/architecture.md, Heavy files on use).
 */
import { filesInApp } from '@gladoffice/heavy-files/in-app'
import { serveNativeOnnx } from '@gladoffice/heavy-files/native-page'
import { APP_DOWNLOADS, modelFolder, modelsSite, ortFolder } from './folder'
import type { CancelRequest, CutReply, WorkerRequest } from './protocol'

/** whether model `file` is already on this device as part of the app (no first-use download) */
export const modelInApp = (file: string): boolean => filesInApp() && !APP_DOWNLOADS.includes(file)

/** a download that failed (offline, the host): worth a retry, unlike a device that cannot run it */
export const isDownloadError = (error: unknown): boolean =>
  /Cannot load|Failed to fetch|NetworkError|Load failed/i.test(
    error instanceof Error ? error.message : String(error),
  )

/** a reply that ends a request */
type Final = Extract<CutReply, { type: 'mask' | 'upscaled' | 'colorized' | 'merged' }>
/** a reply on the way: download progress or tiles done */
type Progress = Extract<CutReply, { type: 'progress' | 'tiles' }>
/** a request as a client writes it; the channel adds the id and the folders */
type Outgoing = WorkerRequest extends infer R
  ? R extends WorkerRequest
    ? Omit<R, 'id' | 'folder' | 'ort' | 'site'>
    : never
  : never

let worker: Worker | null = null
let next = 0
/** the worker ends after this long with no request */
const IDLE_MS = 120_000
let idle: ReturnType<typeof setTimeout> | undefined

function stop() {
  clearTimeout(idle)
  worker?.terminate()
  worker = null
}
const waiting = new Map<
  number,
  { resolve(reply: Final): void; reject(error: Error): void; progress?(reply: Progress): void }
>()

function start(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'cutout' })
  serveNativeOnnx(worker)
  worker.onmessage = (event: MessageEvent<CutReply>) => {
    const reply = event.data
    const job = waiting.get(reply.id)
    if (!job) return
    if (reply.type === 'progress' || reply.type === 'tiles') return job.progress?.(reply)
    waiting.delete(reply.id)
    if (!waiting.size) idle = setTimeout(stop, IDLE_MS)
    if (reply.type === 'error') job.reject(new Error(reply.message))
    else job.resolve(reply)
  }
  worker.onerror = (event) => {
    for (const job of waiting.values())
      job.reject(new Error(event.message || 'cutout worker failed'))
    waiting.clear()
    stop()
  }
  return worker
}

/**
 * Sends a request (its pixels copied and transferred) and resolves with the worker's final
 * reply. Aborting `signal` rejects with its reason (a cancellation) and stops the model: the
 * worker is terminated when no other request waits, and the next request starts a new one.
 */
export function ask(
  request: Outgoing,
  progress?: (reply: Progress) => void,
  signal?: AbortSignal,
): Promise<Final> {
  if (signal?.aborted) return Promise.reject(signal.reason)
  const id = ++next
  clearTimeout(idle)
  return new Promise((resolve, reject) => {
    const settle =
      <T>(done: (value: T) => void) =>
      (value: T) => {
        signal?.removeEventListener('abort', onAbort)
        done(value)
      }
    const onAbort = () => {
      waiting.delete(id)
      if (!waiting.size) stop()
      else {
        // another request waits: the worker stops this one's tiles and goes on with it
        const cancel: CancelRequest = { type: 'cancel', id }
        worker?.postMessage(cancel)
      }
      reject(signal!.reason)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    waiting.set(id, {
      resolve: settle(resolve),
      reject: settle(reject),
      ...(progress && { progress }),
    })
    const message = {
      ...request,
      id,
      folder: modelFolder(),
      ort: ortFolder(),
      site: modelsSite(),
    } as WorkerRequest
    // the pixels are copied (the caller keeps its own) and the copy moves; Colorize's input
    // was made for this request and moves as it is
    const transfer: Transferable[] = []
    if ('data' in message) {
      message.data = new Uint8ClampedArray(message.data)
      transfer.push(message.data.buffer)
    } else transfer.push(message.input.buffer)
    start().postMessage(message, transfer)
  })
}
