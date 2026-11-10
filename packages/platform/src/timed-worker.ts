// SPDX-License-Identifier: Apache-2.0
/**
 * A parse that might never end, run in a Web Worker with a time limit
 * (docs/spec/quality.md, Malformed files): past the limit the worker is terminated, the
 * call is refused with `WorkerTimeoutError` and the next call starts a fresh worker. The
 * page never waits on it, so a pathological input cannot freeze the window.
 *
 * Where there is no Worker (tests, an engine without module workers, a worker that fails
 * to load) the same function runs inline; the callers' own size checks still apply.
 */

/** What the page needs of a Worker; tests pass a fake. */
export interface WorkerLike {
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(message: unknown, transfer?: Transferable[]): void
  terminate(): void
}

/** What the worker side needs of its global scope. */
export interface WorkerScope {
  postMessage(message: unknown): void
  onmessage: ((event: MessageEvent) => void) | null
}

/** A call refused because it ran past its time limit. */
export class WorkerTimeoutError extends Error {
  constructor(readonly ms: number) {
    super(`The worker did not finish within ${ms} ms and was stopped.`)
    this.name = 'WorkerTimeoutError'
  }
}

type Reply =
  | { ready: true }
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; name: string; message: string }

interface Pending {
  resolve(value: unknown): void
  reject(error: unknown): void
  timer: ReturnType<typeof setTimeout>
  timeoutMs: number
  request: unknown
}

/** how long a worker may take to load before the calls waiting on it time out too */
const LOAD_ALLOWANCE_MS = 60_000

export interface TimedWorkerOptions<Request, Response> {
  /** a new worker, or null where there is none */
  create(): WorkerLike | null
  /** the same work on this thread */
  inline(request: Request): Response | Promise<Response>
}

export interface TimedWorker<Request, Response> {
  run(request: Request, timeoutMs: number): Promise<Response>
  dispose(): void
}

export function createTimedWorker<Request, Response>(
  options: TimedWorkerOptions<Request, Response>,
): TimedWorker<Request, Response> {
  let worker: WorkerLike | null = null
  let ready = false
  /** no worker here, or it failed to load: everything runs inline from now on */
  let inlineOnly = false
  let nextId = 0
  const pending = new Map<number, Pending>()

  const stop = () => {
    worker?.terminate()
    worker = null
    ready = false
  }
  const settleAll = (fail: (entry: Pending) => void) => {
    const waiting = [...pending.values()]
    pending.clear()
    for (const entry of waiting) {
      clearTimeout(entry.timer)
      fail(entry)
    }
  }
  const expire = (id: number, timeoutMs: number) =>
    setTimeout(() => {
      const entry = pending.get(id)
      if (!entry) return
      pending.delete(id)
      // the worker is busy with this call and cannot be interrupted: stop it, and
      // refuse whatever was queued behind it too
      stop()
      entry.reject(new WorkerTimeoutError(entry.timeoutMs))
      settleAll((other) => other.reject(new WorkerTimeoutError(other.timeoutMs)))
    }, timeoutMs)
  const runInline = async (request: Request): Promise<Response> => options.inline(request)

  const start = (): WorkerLike | null => {
    if (worker) return worker
    let created: WorkerLike | null
    try {
      created = options.create()
    } catch {
      created = null
    }
    if (!created) {
      inlineOnly = true
      return null
    }
    const own = created
    own.onmessage = (event: MessageEvent<Reply>) => {
      const reply = event.data
      if ('ready' in reply) {
        ready = true
        // the calls posted while it loaded: their clocks start now
        for (const [id, entry] of pending) {
          clearTimeout(entry.timer)
          entry.timer = expire(id, entry.timeoutMs)
        }
        return
      }
      const entry = pending.get(reply.id)
      if (!entry) return
      pending.delete(reply.id)
      clearTimeout(entry.timer)
      if (reply.ok) entry.resolve(reply.value)
      else entry.reject(Object.assign(new Error(reply.message), { name: reply.name }))
    }
    own.onerror = (event: ErrorEvent) => {
      event.preventDefault()
      if (worker !== own) return
      const loaded = ready
      stop()
      if (!loaded) {
        // the module never loaded: this engine cannot run it, so run inline
        inlineOnly = true
        settleAll((entry) => {
          runInline(entry.request as Request).then(entry.resolve, entry.reject)
        })
        return
      }
      // out of memory or another crash on the input itself: running it inline would
      // take the page down with it
      settleAll((entry) => entry.reject(new Error('The worker stopped before it finished.')))
    }
    worker = own
    return own
  }

  return {
    run(request, timeoutMs) {
      const own = inlineOnly ? null : start()
      if (!own) return runInline(request)
      const id = ++nextId
      return new Promise<Response>((resolve, reject) => {
        const timer = expire(id, ready ? timeoutMs : timeoutMs + LOAD_ALLOWANCE_MS)
        pending.set(id, {
          resolve: resolve as (value: unknown) => void,
          reject,
          timer,
          timeoutMs,
          request,
        })
        own.postMessage({ id, request })
      })
    },
    dispose() {
      stop()
      settleAll((entry) => entry.reject(new Error('The worker was disposed.')))
    },
  }
}

/**
 * The worker side: answers each `{ id, request }` with `handle`'s value or error, and
 * says it has loaded first (an error before that means the module could not load).
 */
export function serveTimedWorker<Request, Response>(
  handle: (request: Request) => Response | Promise<Response>,
  scope: WorkerScope = globalThis as unknown as WorkerScope,
): void {
  scope.onmessage = async (event: MessageEvent<{ id: number; request: Request }>) => {
    const { id, request } = event.data
    try {
      scope.postMessage({ id, ok: true, value: await handle(request) } satisfies Reply)
    } catch (error) {
      const { name, message } =
        error instanceof Error ? error : { name: 'Error', message: String(error) }
      scope.postMessage({ id, ok: false, name, message } satisfies Reply)
    }
  }
  scope.postMessage({ ready: true } satisfies Reply)
}
