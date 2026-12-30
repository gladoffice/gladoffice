// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import {
  WorkerTimeoutError,
  createTimedWorker,
  serveTimedWorker,
  type ServeHandle,
  type WorkerLike,
  type WorkerScope,
} from '../src/timed-worker'
import { NewerFormatError, newerFormatOf } from '../src/newer-format'

/** A worker in this thread: messages cross through a task, as structured clones. */
class FakeWorker<Request = number, Response = number> implements WorkerLike {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  terminated = false
  private readonly scope: WorkerScope = {
    onmessage: null,
    postMessage: (data, transfer) => {
      const copy = structuredClone(data, { transfer: transfer ?? [] })
      setTimeout(() => !this.terminated && this.onmessage?.({ data: copy } as MessageEvent))
    },
  }
  constructor(handle: ServeHandle<Request, Response>, load = true) {
    if (load) serveTimedWorker(handle, this.scope)
  }
  postMessage(data: unknown, transfer?: Transferable[]) {
    const copy = structuredClone(data, { transfer: transfer ?? [] })
    setTimeout(() => !this.terminated && this.scope.onmessage?.({ data: copy } as MessageEvent))
  }
  terminate() {
    this.terminated = true
  }
  crash() {
    this.onerror?.(new Event('error') as ErrorEvent)
  }
}

function workers<Request = number, Response = number>(
  handle: ServeHandle<Request, Response>,
  load = true,
) {
  const created: FakeWorker<Request, Response>[] = []
  return {
    created,
    create: () => {
      const worker = new FakeWorker(handle, load)
      created.push(worker)
      return worker
    },
  }
}

const never = () => new Promise<number>(() => {})

describe('timed worker', () => {
  it('a timed worker answers, times out, restarts and falls back inline', async () => {
    vi.useFakeTimers()
    try {
      const fake = workers((n) => (n < 0 ? never() : n * 2))
      const inline = vi.fn((n: number) => n * 3)
      const worker = createTimedWorker<number, number>({ create: fake.create, inline })
      const first = worker.run(21, 1000)
      await vi.advanceTimersByTimeAsync(10)
      await expect(first).resolves.toBe(42)
      expect(inline).not.toHaveBeenCalled()
      expect(fake.created).toHaveLength(1)

      // a parse that never ends: the worker is terminated and the call refused
      const stuck = worker.run(-1, 1000)
      const refused = expect(stuck).rejects.toBeInstanceOf(WorkerTimeoutError)
      await vi.advanceTimersByTimeAsync(1001)
      await refused
      expect(fake.created[0]!.terminated).toBe(true)

      // the next call starts a fresh worker
      const next = worker.run(5, 1000)
      await vi.advanceTimersByTimeAsync(10)
      await expect(next).resolves.toBe(10)
      expect(fake.created).toHaveLength(2)

      // no Worker here: the same work runs inline
      const none = createTimedWorker<number, number>({ create: () => null, inline })
      await expect(none.run(1, 1000)).resolves.toBe(3)
      const throwing = createTimedWorker<number, number>({
        create: () => {
          throw new Error('no module workers')
        },
        inline,
      })
      await expect(throwing.run(2, 1000)).resolves.toBe(6)
    } finally {
      vi.useRealTimers()
    }
  })

  it('the time limit starts when the worker has loaded', async () => {
    vi.useFakeTimers()
    try {
      // a worker whose module takes longer to load than the limit, then answers at once
      const scope: WorkerScope = { onmessage: null, postMessage: () => {} }
      const slow: WorkerLike = {
        onmessage: null,
        onerror: null,
        postMessage: (data) =>
          setTimeout(
            () => scope.onmessage?.({ data: structuredClone(data) } as MessageEvent),
            3000,
          ),
        terminate: () => {},
      }
      setTimeout(() => {
        scope.postMessage = (data) => setTimeout(() => slow.onmessage?.({ data } as MessageEvent))
        serveTimedWorker((n: number) => n + 1, scope)
      }, 2500)
      const worker = createTimedWorker<number, number>({ create: () => slow, inline: () => -1 })
      const answer = expect(worker.run(1, 1000)).resolves.toBe(2)
      await vi.advanceTimersByTimeAsync(3100)
      await answer
    } finally {
      vi.useRealTimers()
    }
  })

  it('a warmed timed worker loads before its first call', async () => {
    vi.useFakeTimers()
    try {
      const handle = vi.fn(never)
      const fake = workers<number, number>(handle)
      const worker = createTimedWorker<number, number>({ create: fake.create, inline: () => 0 })
      worker.warm()
      worker.warm()
      expect(fake.created).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(handle).not.toHaveBeenCalled()

      const refused = expect(worker.run(1, 20)).rejects.toMatchObject({ ms: 20 })
      await vi.advanceTimersByTimeAsync(20)
      await refused
      expect(handle).toHaveBeenCalledOnce()
      expect(fake.created).toHaveLength(1)
      worker.dispose()
      worker.warm()
      expect(fake.created).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a worker that loaded before the timed worker took it runs calls at once', async () => {
    vi.useFakeTimers()
    try {
      const handle = vi.fn(never)
      const loaded = Object.assign(new FakeWorker<number, number>(handle), { loaded: true })
      await vi.advanceTimersByTimeAsync(1)
      const worker = createTimedWorker<number, number>({ create: () => loaded, inline: () => 0 })

      const result = worker.run(1, 20).catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(20)
      expect(handle).toHaveBeenCalledOnce()
      expect(loaded.terminated).toBe(true)
      expect(await result).toMatchObject({ name: 'WorkerTimeoutError', ms: 20 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('a failed warm-up lets the first call start its own worker', async () => {
    const unloaded = workers((n) => n, false)
    const loaded = workers((n) => n * 2)
    const create = vi.fn(loaded.create).mockImplementationOnce(unloaded.create)
    const worker = createTimedWorker<number, number>({ create, inline: () => 0 })
    worker.warm()
    unloaded.created[0]!.crash()
    await expect(worker.run(7, {})).resolves.toBe(14)
    worker.dispose()
  })

  it('carries a thrown error back with its name', async () => {
    const fake = workers(() => {
      throw new RangeError('nope')
    })
    const worker = createTimedWorker<number, number>({ create: fake.create, inline: () => 0 })
    await expect(worker.run(1, 1000)).rejects.toMatchObject({ name: 'RangeError', message: 'nope' })
  })

  it('carries a thrown error back with its own plain fields', async () => {
    const fake = workers(() => {
      throw new NewerFormatError({ format: 'glad', fileSchema: 7, appSchema: 6 })
    })
    const worker = createTimedWorker<number, number>({ create: fake.create, inline: () => 0 })
    const error = await worker.run(1, 1000).catch((e: unknown) => e)
    expect(error).toMatchObject({ name: 'NewerFormatError', code: 'newer_format' })
    expect(newerFormatOf(error)).toEqual({ format: 'glad', fileSchema: 7, appSchema: 6 })
  })

  it('runs inline when the worker fails to load, and refuses when it crashes later', async () => {
    const unloaded = workers((n) => n, false)
    const inline = vi.fn((n: number) => -n)
    const worker = createTimedWorker<number, number>({ create: unloaded.create, inline })
    const pending = worker.run(4, 1000)
    unloaded.created[0]!.crash()
    await expect(pending).resolves.toBe(-4)
    // this engine cannot load it: later calls go inline straight away
    await expect(worker.run(5, 1000)).resolves.toBe(-5)
    expect(unloaded.created).toHaveLength(1)

    const loaded = workers(never)
    const crashing = createTimedWorker<number, number>({ create: loaded.create, inline })
    const lost = crashing.run(1, 1000)
    await new Promise((resolve) => setTimeout(resolve, 5))
    loaded.created[0]!.crash()
    await expect(lost).rejects.toThrow(/stopped/)
    expect(inline).toHaveBeenCalledTimes(2)
  })

  it('asks for a worker again when neither it nor the inline copy could run, as with the connection gone', async () => {
    const unloaded = workers<number, number>((n) => n, false)
    const loaded = workers<number, number>((n) => n * 2)
    const create = vi.fn(loaded.create).mockImplementationOnce(unloaded.create)
    const inline = () => Promise.reject(new TypeError('Failed to fetch'))
    const worker = createTimedWorker<number, number>({ create, inline })
    const first = worker.run(1, 100)
    unloaded.created[0]!.crash()
    await expect(first).rejects.toThrow('Failed to fetch')
    expect(await worker.run(2, 100)).toBe(4)
  })

  it('a worker that could not load a part of its code is replaced for the next call, as it keeps the failed import', async () => {
    const offline = workers<number, number>(() =>
      Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/a.js')),
    )
    const online = workers<number, number>((n) => n * 2)
    const create = vi.fn(online.create).mockImplementationOnce(offline.create)
    const worker = createTimedWorker<number, number>({ create, inline: never })
    await expect(worker.run(1, 100)).rejects.toThrow('dynamically imported module')
    expect(offline.created[0]!.terminated).toBe(true)
    expect(await worker.run(2, 100)).toBe(4)
  })

  it('a call whose buffers went with a worker that never loaded is refused, not run inline', async () => {
    const unloaded = workers<Uint8Array, number>((bytes) => bytes.length, false)
    const inline = vi.fn((bytes: Uint8Array) => bytes.length)
    const worker = createTimedWorker<Uint8Array, number>({ create: unloaded.create, inline })
    const sent = new Uint8Array(3)
    const lost = worker.run(sent, { transfer: [sent.buffer] })
    const kept = worker.run(new Uint8Array(4), {})
    unloaded.created[0]!.crash()
    await expect(lost).rejects.toThrow(/stopped/)
    await expect(kept).resolves.toBe(4)
    expect(inline).toHaveBeenCalledOnce()
  })

  it('a timed worker transfers buffers both ways', async () => {
    let received: Uint8Array | null = null
    const fake = workers<Uint8Array, Uint8Array>((bytes, call) => {
      received = bytes
      const answer = bytes.map((byte) => byte + 1)
      call.transfer([answer.buffer])
      return answer
    })
    const worker = createTimedWorker<Uint8Array, Uint8Array>({
      create: fake.create,
      inline: (bytes) => bytes,
    })
    const sent = new Uint8Array([1, 2, 3])
    const answer = await worker.run(sent, { timeoutMs: 1000, transfer: [sent.buffer] })
    // moved, not copied: the page's buffer is detached
    expect(sent.byteLength).toBe(0)
    expect([...received!]).toEqual([1, 2, 3])
    expect([...answer]).toEqual([2, 3, 4])
  })

  it('a timed worker reports progress', async () => {
    const fake = workers<number, number>(async (n, call) => {
      for (let i = 1; i <= n; i++) call.progress(i / n)
      return n
    })
    const inline = vi.fn((n: number, call: { progress(value: unknown): void }) => {
      call.progress(1)
      return -n
    })
    const worker = createTimedWorker<number, number>({ create: fake.create, inline })
    const heard: unknown[] = []
    await expect(
      worker.run(4, { timeoutMs: 1000, progress: (share) => heard.push(share) }),
    ).resolves.toBe(4)
    expect(heard).toEqual([0.25, 0.5, 0.75, 1])

    // inline, the same callback hears it
    const none = createTimedWorker<number, number>({ create: () => null, inline })
    const inlineHeard: unknown[] = []
    await expect(none.run(2, { progress: (share) => inlineHeard.push(share) })).resolves.toBe(-2)
    expect(inlineHeard).toEqual([1])
  })

  it('a quiet limit counts from the last progress', async () => {
    vi.useFakeTimers()
    try {
      const step = () => new Promise((done) => setTimeout(done, 80))
      const fake = workers<number, number>(async (n, call) => {
        for (let i = 0; i < n; i++) {
          await step()
          call.progress(i)
        }
        return n < 0 ? never() : n
      })
      const worker = createTimedWorker<number, number>({ create: fake.create, inline: () => 0 })
      const limit = { timeoutMs: 100, quiet: true }
      const long = worker.run(5, limit)
      await vi.advanceTimersByTimeAsync(500)
      await expect(long).resolves.toBe(5)
      const stuck = expect(worker.run(-1, limit)).rejects.toMatchObject({
        name: 'WorkerTimeoutError',
      })
      await vi.advanceTimersByTimeAsync(101)
      await stuck
    } finally {
      vi.useRealTimers()
    }
  })

  it('an aborted call stops the worker and the other calls go on', async () => {
    const fake = workers<number, number>((n) => (n < 0 ? never() : n * 2))
    const worker = createTimedWorker<number, number>({ create: fake.create, inline: () => 0 })
    const controller = new AbortController()
    const stuck = worker.run(-1, { signal: controller.signal })
    const other = worker.run(7, 1000)
    // aborted before the worker took either call
    controller.abort()
    await expect(stuck).rejects.toMatchObject({ name: 'AbortError' })
    expect(fake.created[0]!.terminated).toBe(true)
    // the call queued behind it is posted again to a fresh worker
    await expect(other).resolves.toBe(14)
    expect(fake.created).toHaveLength(2)

    // already aborted: refused without starting anything
    await expect(worker.run(1, { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(fake.created).toHaveLength(2)
  })

  it('a call with no time limit is never stopped', async () => {
    vi.useFakeTimers()
    try {
      let finish: (n: number) => void = () => {}
      const fake = workers<number, number>(() => new Promise<number>((done) => (finish = done)))
      const worker = createTimedWorker<number, number>({ create: fake.create, inline: () => 0 })
      const slow = worker.run(1, {})
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(fake.created[0]!.terminated).toBe(false)
      finish(9)
      await vi.advanceTimersByTimeAsync(10)
      await expect(slow).resolves.toBe(9)
    } finally {
      vi.useRealTimers()
    }
  })
})
