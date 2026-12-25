// SPDX-License-Identifier: Apache-2.0
/**
 * Work that might never end, or that is simply long, run in a reusable Web Worker
 * (docs/spec/quality.md, Malformed files and Main-thread work): past its time limit the
 * worker is terminated, the call is refused with `WorkerTimeoutError` and the next call
 * starts a fresh worker. The page never waits on it, so a pathological input cannot freeze
 * the window.
 *
 * A call may move buffers (`transfer`, both ways), hear the worker's progress, be
 * cancelled by an `AbortSignal` (the worker is terminated, as a call cannot be interrupted
 * otherwise; the calls queued behind it go to a fresh worker) and run with no time limit.
 *
 * Where there is no Worker (tests, an engine without module workers, a worker that fails
 * to load) the same function runs inline; the callers' own size checks still apply. A call
 * that moved buffers to a worker that then fails is refused: its caller has the input.
 */
import { isStaleChunkError } from './stale-chunk'

/** What the page needs of a Worker; tests pass a fake. */
export interface WorkerLike {
  /** the creator already received the worker's ready message */
  loaded?: boolean
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(message: unknown, transfer?: Transferable[]): void
  terminate(): void
}

/** What the worker side needs of its global scope. */
export interface WorkerScope {
  postMessage(message: unknown, transfer?: Transferable[]): void
  onmessage: ((event: MessageEvent) => void) | null
}

/** A call refused because it ran past its time limit. */
export class WorkerTimeoutError extends Error {
  readonly ms: number
  // a plain field, no parameter property: Node's type stripping loads this file in the tools
  // (tools/verify-mp4.mjs) and refuses them (tsconfig.json, erasableSyntaxOnly)
  constructor(ms: number) {
    super(`The worker did not finish within ${ms} ms and was stopped.`)
    this.name = 'WorkerTimeoutError'
    this.ms = ms
  }
}

/** What a call's handler can do besides answering (on either side). */
export interface CallContext {
  /** passes `value` to the caller's `progress` callback */
  progress(value: unknown): void
  /** buffers to move, not copy, with the answer (worker side only; inline it is a no-op) */
  transfer(list: Transferable[]): void
}

/** The worker side's handler. */
export type ServeHandle<Request, Response> = (
  request: Request,
  call: CallContext,
) => Response | Promise<Response>

export interface RunOptions {
  /** the time limit once the worker has loaded; left out, the call has none */
  timeoutMs?: number
  /** what a worker that is still loading has on top of it (0: one clock); left out, 60 s */
  loadMs?: number
  /** buffers in the request to move to the worker instead of copying */
  transfer?: Transferable[]
  /** hears each value the handler reports */
  progress?: (value: unknown) => void
  /** aborting it terminates the worker and rejects the call with the signal's reason */
  signal?: AbortSignal
}

type Reply =
  | { ready: true }
  | { id: number; progress: unknown }
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; name: string; message: string; fields?: Record<string, Primitive> }

type Primitive = string | number | boolean

/** an error's own plain fields (a code, a version), which a copy keeps across the worker */
function plainFields(error: unknown): Record<string, Primitive> | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const fields = Object.entries(error).filter(
    ([key, value]) => key !== 'stack' && ['string', 'number', 'boolean'].includes(typeof value),
  )
  return fields.length ? (Object.fromEntries(fields) as Record<string, Primitive>) : undefined
}

interface Pending {
  resolve(value: unknown): void
  reject(error: unknown): void
  timer: ReturnType<typeof setTimeout> | undefined
  options: RunOptions
  request: unknown
  /** detaches the abort listener */
  release(): void
}

/** how long a worker may take to load before the calls waiting on it time out too */
const LOAD_ALLOWANCE_MS = 60_000

export interface TimedWorkerOptions<Request, Response> {
  /** a new or warmed worker, or null where there is none */
  create(): WorkerLike | null
  /** the same work on this thread */
  inline(request: Request, call: CallContext): Response | Promise<Response>
}

export interface TimedWorker<Request, Response> {
  /** Start loading the worker without posting a call. */
  warm(): void
  /** `limit` is a time limit in ms, or the call's options */
  run(request: Request, limit: number | RunOptions): Promise<Response>
  dispose(): void
}

/** the rejection of a call whose signal was aborted without a reason of its own */
const abortReason = (signal: AbortSignal): unknown =>
  signal.reason ?? new DOMException('The action was cancelled.', 'AbortError')

export function createTimedWorker<Request, Response>(
  options: TimedWorkerOptions<Request, Response>,
): TimedWorker<Request, Response> {
  let worker: WorkerLike | null = null
  let ready = false
  /** no worker here, or it failed to load: calls run inline, until one fails there too */
  let inlineOnly = false
  let disposed = false
  let nextId = 0
  const pending = new Map<number, Pending>()

  const stop = () => {
    worker?.terminate()
    worker = null
    ready = false
  }
  const take = (id: number): Pending | undefined => {
    const entry = pending.get(id)
    if (!entry) return undefined
    pending.delete(id)
    clearTimeout(entry.timer)
    entry.release()
    return entry
  }
  const settleAll = (fail: (entry: Pending) => void) => {
    for (const id of [...pending.keys()]) fail(take(id)!)
  }
  /** a call that cannot run again: its input crashed the worker, or its buffers went with it */
  const refuseStopped = (entry: Pending) =>
    entry.reject(new Error('The worker stopped before it finished.'))
  /** the clock of call `id`: the load allowance until the worker is ready, then its limit */
  const clock = (id: number, entry: Pending) => {
    clearTimeout(entry.timer)
    const { timeoutMs: limit, loadMs = LOAD_ALLOWANCE_MS } = entry.options
    const ms = ready ? limit : (limit ?? 0) + loadMs
    entry.timer = ms === undefined || !Number.isFinite(ms) ? undefined : expire(id, ms)
  }
  const expire = (id: number, ms: number) =>
    setTimeout(() => {
      const entry = take(id)
      if (!entry) return
      // the worker is busy with this call and cannot be interrupted: stop it, and
      // refuse whatever was queued behind it too
      stop()
      const limitOf = (one: Pending) => one.options.timeoutMs ?? LOAD_ALLOWANCE_MS
      entry.reject(new WorkerTimeoutError(limitOf(entry)))
      settleAll((other) => other.reject(new WorkerTimeoutError(limitOf(other))))
    }, ms)
  const context = (progress: RunOptions['progress']): CallContext => ({
    progress: (value) => progress?.(value),
    transfer: () => {},
  })
  // ends as in the worker: by its answer, the signal or the time limit; what then still runs
  // cannot be stopped, only its answer is dropped
  const runInline = (request: Request, call: RunOptions) =>
    new Promise<Response>((resolve, reject) => {
      const { signal, timeoutMs = Infinity, loadMs = LOAD_ALLOWANCE_MS } = call
      const onAbort = () => reject(abortReason(signal!))
      signal?.addEventListener('abort', onAbort, { once: true })
      const late = () => reject(new WorkerTimeoutError(timeoutMs))
      const timer = Number.isFinite(timeoutMs) ? setTimeout(late, timeoutMs + loadMs) : undefined
      const work = async () => options.inline(request, context(call.progress))
      work()
        .catch((error: unknown) => {
          // the connection may have been gone for both: a new worker asks the network again,
          // while the page keeps an import() that failed as failed
          inlineOnly = false
          throw error
        })
        .finally(() => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
        })
        .then(resolve, reject)
    })

  const start = (warming = false): WorkerLike | null => {
    if (worker) return worker
    let created: WorkerLike | null
    try {
      created = options.create()
    } catch {
      if (warming) return null
      created = null
    }
    if (!created) {
      inlineOnly = true
      return null
    }
    const own = created
    ready = own.loaded === true
    own.onmessage = (event: MessageEvent<Reply>) => {
      const reply = event.data
      if ('ready' in reply) {
        ready = true
        // the calls posted while it loaded: their clocks start now
        for (const [id, entry] of pending) if (entry.options.loadMs !== 0) clock(id, entry)
        return
      }
      if ('progress' in reply) {
        pending.get(reply.id)?.options.progress?.(reply.progress)
        return
      }
      const entry = take(reply.id)
      if (!entry) return
      if (reply.ok) entry.resolve(reply.value)
      else {
        if (isStaleChunkError(reply.message) && !pending.size) stop()
        entry.reject(Object.assign(new Error(reply.message), reply.fields, { name: reply.name }))
      }
    }
    own.onerror = (event: ErrorEvent) => {
      event.preventDefault()
      if (worker !== own) return
      const loaded = ready
      stop()
      if (!pending.size) return
      if (!loaded) {
        // the module never loaded: this engine cannot run it, so run inline
        inlineOnly = true
        settleAll((entry) => {
          if (entry.options.transfer?.length) refuseStopped(entry)
          else runInline(entry.request as Request, entry.options).then(entry.resolve, entry.reject)
        })
        return
      }
      // out of memory or another crash on the input itself: running it inline would
      // take the page down with it
      settleAll(refuseStopped)
    }
    worker = own
    return own
  }

  /** posts call `id` to the worker (starting one if needed) */
  const post = (id: number, entry: Pending) => {
    const own = start()
    if (!own) {
      take(id)
      runInline(entry.request as Request, entry.options).then(entry.resolve, entry.reject)
      return
    }
    clock(id, entry)
    own.postMessage({ id, request: entry.request }, entry.options.transfer ?? [])
  }

  /**
   * Call `id` was aborted: the worker is terminated, as it cannot be interrupted. The
   * calls queued behind it are posted again to a fresh worker, unless they moved buffers
   * that went with the old one.
   */
  const abort = (id: number) => {
    const entry = take(id)
    if (!entry) return
    stop()
    entry.reject(abortReason(entry.options.signal!))
    for (const [otherId, other] of [...pending]) {
      if (other.options.transfer?.length) {
        take(otherId)
        refuseStopped(other)
      } else post(otherId, other)
    }
  }

  return {
    warm() {
      if (!disposed && !inlineOnly) start(true)
    },
    run(request, limit) {
      const call: RunOptions = typeof limit === 'number' ? { timeoutMs: limit } : limit
      const { signal } = call
      if (signal?.aborted) return Promise.reject(abortReason(signal))
      if (inlineOnly || !start()) return runInline(request, call)
      const id = ++nextId
      return new Promise<Response>((resolve, reject) => {
        const onAbort = () => abort(id)
        signal?.addEventListener('abort', onAbort, { once: true })
        const entry: Pending = {
          resolve: resolve as (value: unknown) => void,
          reject,
          timer: undefined,
          options: call,
          request,
          release: () => signal?.removeEventListener('abort', onAbort),
        }
        pending.set(id, entry)
        post(id, entry)
      })
    },
    dispose() {
      disposed = true
      stop()
      settleAll((entry) => entry.reject(new Error('The worker was disposed.')))
    },
  }
}

/**
 * The worker side: answers each `{ id, request }` with `handle`'s value or error, and
 * says it has loaded first (an error before that means the module could not load).
 * `handle` may report progress and name buffers to move with its answer.
 */
export function serveTimedWorker<Request, Response>(
  handle: ServeHandle<Request, Response>,
  scope: WorkerScope = globalThis as unknown as WorkerScope,
): void {
  scope.onmessage = async (event: MessageEvent<{ id: number; request: Request }>) => {
    const { id, request } = event.data
    let transfer: Transferable[] = []
    const call: CallContext = {
      progress: (progress) => scope.postMessage({ id, progress } satisfies Reply),
      transfer: (list) => {
        transfer = list
      },
    }
    try {
      const value = await handle(request, call)
      scope.postMessage({ id, ok: true, value } satisfies Reply, transfer)
    } catch (error) {
      const { name, message } =
        error instanceof Error ? error : { name: 'Error', message: String(error) }
      const fields = plainFields(error)
      scope.postMessage({
        id,
        ok: false,
        name,
        message,
        ...(fields ? { fields } : {}),
      } satisfies Reply)
    }
  }
  scope.postMessage({ ready: true } satisfies Reply)
}
