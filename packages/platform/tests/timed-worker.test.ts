// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import {
  WorkerTimeoutError,
  createTimedWorker,
  serveTimedWorker,
  type WorkerLike,
  type WorkerScope,
} from '../src/timed-worker'

/** A worker in this thread: messages cross through a task, as structured clones. */
class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  terminated = false
  private readonly scope: WorkerScope = {
    onmessage: null,
    postMessage: (data) =>
      setTimeout(() => !this.terminated && this.onmessage?.({ data } as MessageEvent)),
  }
  constructor(handle: (n: number) => number | Promise<number>, load = true) {
    if (load) serveTimedWorker(handle, this.scope)
  }
  postMessage(data: unknown) {
    const copy = structuredClone(data)
    setTimeout(() => !this.terminated && this.scope.onmessage?.({ data: copy } as MessageEvent))
  }
  terminate() {
    this.terminated = true
  }
  crash() {
    this.onerror?.(new Event('error') as ErrorEvent)
  }
}

function workers(handle: (n: number) => number | Promise<number>, load = true) {
  const created: FakeWorker[] = []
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

  it('carries a thrown error back with its name', async () => {
    const fake = workers(() => {
      throw new RangeError('nope')
    })
    const worker = createTimedWorker<number, number>({ create: fake.create, inline: () => 0 })
    await expect(worker.run(1, 1000)).rejects.toMatchObject({ name: 'RangeError', message: 'nope' })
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
})
