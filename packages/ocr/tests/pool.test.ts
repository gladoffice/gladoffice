// SPDX-License-Identifier: Apache-2.0
// docs/spec/native-compute.md, Multi-core OCR
import { afterEach, expect, it, vi } from 'vitest'
import {
  OCR_MAX_WORKERS,
  OCR_UNKNOWN_MEMORY_WORKERS,
  OcrPool,
  ocrPoolSize,
  ocrWorkerMb,
  type PageOutcome,
} from '../src/pool'

interface Fake {
  id: number
  terminated: boolean
  terminate(): Promise<void>
}

function fakes() {
  const made: Fake[] = []
  const create = vi.fn(async () => {
    const w: Fake = {
      id: made.length,
      terminated: false,
      async terminate() {
        w.terminated = true
      },
    }
    made.push(w)
    return w
  })
  return { made, create }
}

const later = (ms: number) => new Promise((r) => setTimeout(r, ms))

afterEach(() => vi.useRealTimers())

it('the pool delivers results in page order whatever order the pages finish', async () => {
  const { create } = fakes()
  const pool = new OcrPool(create, null)
  const finished: number[] = []
  const delivered: [number, PageOutcome<string>][] = []
  // later pages finish first
  await pool.run({
    count: 6,
    size: 3,
    async task(_w, i) {
      await later((6 - i) * 5)
      finished.push(i)
      return `page ${i}`
    },
    async deliver(i, outcome) {
      await later(1)
      delivered.push([i, outcome])
    },
  })
  expect(finished).not.toEqual([0, 1, 2, 3, 4, 5])
  expect(delivered).toEqual([0, 1, 2, 3, 4, 5].map((i) => [i, { value: `page ${i}` }]))
})

it('the pool uses at most its size and one worker for one page', async () => {
  const { made, create } = fakes()
  const pool = new OcrPool(create, 1000)
  let busy = 0
  let most = 0
  const task = async () => {
    most = Math.max(most, ++busy)
    await later(5)
    busy--
  }
  await pool.run({ count: 1, size: 4, task, deliver() {} })
  expect(made.length).toBe(1)
  await pool.run({ count: 10, size: 4, task, deliver() {} })
  expect(most).toBe(4)
  expect(made.length).toBe(4)
  pool.dispose()
  await later(0)
  expect(made.every((w) => w.terminated)).toBe(true)
})

it('after a run the pool keeps one warm worker and ends the others', async () => {
  const { made, create } = fakes()
  const pool = new OcrPool(create, 1000)
  const task = () => later(2)
  await pool.run({ count: 8, size: 4, task, deliver() {} })
  await later(0)
  expect(made.map((w) => w.terminated)).toEqual([false, true, true, true])
  expect(pool.workers).toBe(1)
  // the warm one serves the next run, which starts only what it lacks
  await pool.run({ count: 8, size: 3, task, deliver() {} })
  await later(0)
  expect(made.length).toBe(6)
  expect(made.filter((w) => !w.terminated).map((w) => w.id)).toEqual([0])
  pool.dispose()
  await later(0)
  expect(made.every((w) => w.terminated)).toBe(true)
})

it('the other workers start once the first one is ready', async () => {
  let ready!: () => void
  const first = new Promise<void>((r) => (ready = r))
  const started: number[] = []
  const pool = new OcrPool(async () => {
    started.push(started.length)
    if (started.length === 1) await first
    return { terminate: async () => {} }
  }, null)
  const run = pool.run({ count: 4, size: 3, task: async () => 1, deliver() {} })
  await later(5)
  expect(started).toEqual([0])
  ready()
  await run
  expect(started).toEqual([0, 1, 2])
})

it('a starting worker reports its language download', async () => {
  const pool = new OcrPool(async (report) => {
    await later(1)
    report({ status: 'loading language traineddata', progress: 0.5 })
    return { terminate: async () => {} }
  }, null)
  const seen: [number, string][] = []
  await pool.run({
    count: 2,
    size: 1,
    task: async () => 1,
    deliver() {},
    onProgress: (index, p) => seen.push([index, p.status]),
  })
  expect(seen).toEqual([[0, 'loading language traineddata']])
})

it('a pool kept idle ends its workers after keepMs', async () => {
  vi.useFakeTimers()
  const { made, create } = fakes()
  const idle = vi.fn()
  const pool = new OcrPool(create, 120_000, idle)
  const run = pool.run({ count: 3, size: 2, task: async () => 1, deliver() {} })
  await vi.runAllTimersAsync().catch(() => {})
  await run
  await vi.advanceTimersByTimeAsync(120_000)
  expect(made.every((w) => w.terminated)).toBe(true)
  expect(idle).toHaveBeenCalledOnce()
})

it('a failing page is reported and the others are kept', async () => {
  const { made, create } = fakes()
  const pool = new OcrPool(create, 1000)
  const delivered: PageOutcome<number>[] = []
  await pool.run({
    count: 5,
    size: 2,
    async task(_w, i) {
      await later(2)
      if (i === 2) throw new Error('bad page')
      return i
    },
    deliver(_i, outcome) {
      delivered.push(outcome)
    },
  })
  expect(delivered.map((o) => ('value' in o ? o.value : (o.error as Error).message))).toEqual([
    0,
    1,
    'bad page',
    3,
    4,
  ])
  // the worker that threw is replaced, not reused; then one of the two left stays warm
  await later(0)
  expect(made.length).toBe(3)
  expect(made.filter((w) => w.terminated).length).toBe(2)
  pool.dispose()
})

it('a page error that is not the worker’s keeps the worker', async () => {
  const { made, create } = fakes()
  const pool = new OcrPool(create, null)
  const outcomes: PageOutcome<number>[] = []
  await pool.run({
    count: 4,
    size: 1,
    async task(_w, i) {
      if (i === 1) throw new RangeError('drawing failed')
      return i
    },
    pageOnly: (error) => error instanceof RangeError,
    deliver(_i, outcome) {
      outcomes.push(outcome)
    },
  })
  expect(outcomes.filter((o) => 'error' in o)).toHaveLength(1)
  expect(made.length).toBe(1)
})

it('a worker that dies fails its page, and the run goes on with a fresh worker', async () => {
  const deaths: ((e: Error) => void)[] = []
  const made: { id: number; terminated: boolean }[] = []
  const pool = new OcrPool(async () => {
    const w = {
      id: made.length,
      terminated: false,
      died: new Promise<Error>((resolve) => deaths.push(resolve)),
      async terminate() {
        w.terminated = true
      },
    }
    made.push(w)
    return w
  }, 1000)
  const outcomes: [number, string][] = []
  const run = pool.run({
    count: 3,
    size: 1,
    // the first worker hangs on page 0, as a crashed tesseract.js worker leaves its job
    task: (w, i) => (w.id === 0 ? new Promise<number>(() => {}) : Promise.resolve(i)),
    deliver(i, outcome) {
      outcomes.push([i, 'error' in outcome ? (outcome.error as Error).message : 'read'])
    },
  })
  await later(5)
  deaths[0]!(new Error('worker crashed'))
  await run
  expect(outcomes).toEqual([
    [0, 'worker crashed'],
    [1, 'read'],
    [2, 'read'],
  ])
  expect(made.map((w) => w.terminated)).toEqual([true, false])

  // a kept worker that dies while idle is replaced before the next run uses it
  deaths[1]!(new Error('worker crashed'))
  await later(0)
  await pool.run({ count: 1, size: 1, task: async (w) => w.id, deliver() {} })
  expect(made.length).toBe(3)
  pool.dispose()
})

it('a worker that cannot start fails the run', async () => {
  const pool = new OcrPool(() => Promise.reject(new Error('no language data')), 1000)
  await expect(pool.run({ count: 3, size: 2, task: async () => 1, deliver() {} })).rejects.toThrow(
    'no language data',
  )
})

it('cancelling the pool ends every worker and rejects at once', async () => {
  const { made, create } = fakes()
  const pool = new OcrPool(create, 1000)
  const controller = new AbortController()
  const delivered: number[] = []
  let started = 0
  const run = pool.run({
    count: 8,
    size: 3,
    signal: controller.signal,
    async task(_w, i) {
      started++
      // a page that never finishes on its own: only ending the worker stops it
      await new Promise(() => {})
      return i
    },
    deliver(i) {
      delivered.push(i)
    },
  })
  await later(5)
  expect(started).toBe(3)
  controller.abort(new Error('cancelled'))
  await expect(run).rejects.toThrow('cancelled')
  expect(made.length).toBe(3)
  expect(made.every((w) => w.terminated)).toBe(true)
  expect(pool.workers).toBe(0)
  expect(delivered).toEqual([])

  // beforeTask throwing (the AI run's stop) cancels the same way
  let calls = 0
  const stopped = pool.run({
    count: 8,
    size: 2,
    beforeTask() {
      if (++calls > 3) throw new Error('stop')
    },
    task: () => later(2).then(() => 1),
    deliver() {},
  })
  await expect(stopped).rejects.toThrow('stop')
  expect(made.slice(3).every((w) => w.terminated)).toBe(true)
})

it('the pool size follows cores, memory, page size and the cap', () => {
  const a4 = 8.7
  expect(ocrPoolSize(1, a4, { cores: 20, memoryGb: 8 })).toBe(1)
  expect(ocrPoolSize(12, a4, { cores: 20, memoryGb: 8 })).toBe(OCR_MAX_WORKERS)
  expect(ocrPoolSize(12, a4, { cores: 3, memoryGb: 8 })).toBe(2)
  expect(ocrPoolSize(12, a4, { cores: 1, memoryGb: 8 })).toBe(1)
  // a quarter of the memory, one worker's size each: about 166 MB for A4, 492 MB for 32 MP
  expect(ocrWorkerMb(a4)).toBeCloseTo(166, 0)
  expect(ocrPoolSize(12, a4, { cores: 20, memoryGb: 2 })).toBe(3)
  expect(ocrPoolSize(12, 32, { cores: 20, memoryGb: 4 })).toBe(2)
  expect(ocrPoolSize(12, 32, { cores: 20, memoryGb: 2 })).toBe(1)
  // the browser does not say (Firefox, Safari): two workers at most
  expect(ocrPoolSize(12, a4, { cores: 20 })).toBe(OCR_UNKNOWN_MEMORY_WORKERS)
  expect(OCR_UNKNOWN_MEMORY_WORKERS).toBe(2)
  // unknown cores: two assumed, so one worker
  expect(ocrPoolSize(12, a4, {})).toBe(1)
})

it('native engines plan with their own memory and are not held to two where it is unknown', () => {
  const native = (megapixels: number) => 20 + 3 * megapixels
  expect(ocrPoolSize(12, 8.7, { cores: 20, memoryGb: 1 }, native)).toBe(OCR_MAX_WORKERS)
  expect(ocrPoolSize(12, 8.7, { cores: 20, memoryGb: 1 })).toBe(1)
  expect(ocrPoolSize(12, 8.7, { cores: 20 }, native)).toBe(OCR_MAX_WORKERS)
})
