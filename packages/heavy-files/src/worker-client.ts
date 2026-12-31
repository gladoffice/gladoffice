// SPDX-License-Identifier: Apache-2.0
// The page's side of a model worker (speech to text, translation on the device): one worker for
// the page, started on first use and ended after two minutes with no request, so its models' memory
// goes with it.

/** what such a worker answers, by the request's id; `AbortError` as the message: cancelled */
export type WorkerReply<Progress> =
  | { type: 'progress'; id: number; progress: Progress }
  | { type: 'result'; id: number }
  | { type: 'error'; id: number; message: string }

interface Asking<Progress> {
  signal?: AbortSignal | undefined
  onProgress?: ((progress: Progress) => void) | undefined
  transfer?: Transferable[]
}

const IDLE_MS = 120_000

const abortError = () => new DOMException('Cancelled', 'AbortError')

export function workerClient<Progress, Reply extends WorkerReply<Progress>>(
  create: () => Worker,
  failure: string,
) {
  let worker: Worker | null = null
  /** a WebAssembly runtime that crashed stays broken: the next request starts a new worker */
  let broken = false
  let next = 0
  let idle: ReturnType<typeof setTimeout> | undefined
  const listeners = new Map<number, (reply: Reply | WorkerReply<Progress>) => void>()

  const stop = () => {
    clearTimeout(idle)
    worker?.terminate()
    worker = null
    broken = false
  }
  const start = (): Worker => {
    if (worker) return worker
    worker = create()
    worker.onmessage = (event: MessageEvent<Reply>) => listeners.get(event.data.id)?.(event.data)
    worker.onerror = (event) => {
      for (const [id, listen] of listeners)
        listen({ type: 'error', id, message: event.message || failure })
      stop()
    }
    return worker
  }

  /** sends the request with its id; a Cancel sends `{ type: 'cancel', id }` */
  return (
    request: object,
    { signal, onProgress, transfer = [] }: Asking<Progress> = {},
  ): Promise<Extract<Reply, { type: 'result' }>> => {
    if (signal?.aborted) return Promise.reject(abortError())
    const id = ++next
    clearTimeout(idle)
    return new Promise((resolve, reject) => {
      const done = () => {
        signal?.removeEventListener('abort', onAbort)
        listeners.delete(id)
        if (listeners.size) return
        if (broken) stop()
        else idle = setTimeout(stop, IDLE_MS)
      }
      const onAbort = () => {
        worker?.postMessage({ type: 'cancel', id })
        done()
        reject(abortError())
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      listeners.set(id, (reply) => {
        if (reply.type === 'progress') return onProgress?.(reply.progress)
        if (reply.type === 'error' && reply.message !== 'AbortError') broken = true
        done()
        if (reply.type === 'result') resolve(reply as Extract<Reply, { type: 'result' }>)
        else reject(reply.message === 'AbortError' ? abortError() : new Error(reply.message))
      })
      start().postMessage({ ...request, id }, transfer)
    })
  }
}
