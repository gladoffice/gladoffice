// SPDX-License-Identifier: Apache-2.0
/**
 * A one-shot job in a Web Worker that reports progress and can be cancelled (docs/spec/shell.md,
 * Long actions give immediate, visible progress). The worker posts `{ progress: share }` (0–1)
 * as it goes, then its answer, or `{ error: message }`. Aborting the signal terminates the
 * worker at once and rejects with the signal's reason, an `AbortError` by default, which the
 * shell treats as the user's own cancellation (`isPlatformCancellation`). The worker is
 * terminated whenever the job ends.
 */

export interface WorkerTaskOptions {
  /** aborting it stops the job */
  signal?: AbortSignal
  /** hears each `{ progress }` the worker posts */
  progress?: (share: number) => void
  transfer?: Transferable[]
  /** the message when the worker itself fails (it could not load, or crashed) */
  failure?: string
}

/** the rejection of a job the user cancelled */
export function abortError(): DOMException {
  return new DOMException('The action was cancelled.', 'AbortError')
}

export function runWorkerTask<T>(
  worker: Worker,
  message: unknown,
  { signal, progress, transfer = [], failure = 'The worker failed.' }: WorkerTaskOptions = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const end = (settle: () => void) => {
      signal?.removeEventListener('abort', onAbort)
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      worker.terminate()
      settle()
    }
    const onAbort = () => end(() => reject(signal?.reason ?? abortError()))
    if (signal?.aborted) return onAbort()
    signal?.addEventListener('abort', onAbort, { once: true })
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as { progress?: unknown; error?: unknown } | null
      if (typeof data?.progress === 'number') return progress?.(data.progress)
      if (typeof data?.error === 'string') {
        const error = data.error
        return end(() => reject(new Error(error)))
      }
      end(() => resolve(data as T))
    }
    worker.onerror = (event) => end(() => reject(new Error(event.message || failure)))
    worker.onmessageerror = () => end(() => reject(new Error(failure)))
    worker.postMessage(message, transfer)
  })
}

/**
 * `work`, or the signal's reason as soon as it is aborted: for work that cannot itself be
 * stopped, whose answer is then dropped.
 */
export function untilAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    if (signal.aborted) return onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

/**
 * Hears a share (0–1) and passes it on only when the whole percent changes, so a loop
 * over thousands of blocks posts at most about a hundred messages.
 */
export function wholePercents(hear: (share: number) => void): (share: number) => void {
  let shown = -1
  return (share) => {
    const percent = Math.floor(share * 100)
    if (percent !== shown) hear((shown = percent) / 100)
  }
}
