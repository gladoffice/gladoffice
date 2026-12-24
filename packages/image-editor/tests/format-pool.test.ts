// SPDX-License-Identifier: Apache-2.0
// The format workers for a batch (docs/spec/native-compute.md, Multi-core batch).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/platform/map-limited', () => ({ batchLimit: () => 2 }))

/** a worker that answers only when the test says so */
class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  posted: { id: number; request: unknown }[] = []
  terminated = false
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(message: { id: number; request: unknown }) {
    this.posted.push(message)
  }
  terminate() {
    this.terminated = true
  }
  answer(id: number) {
    this.onmessage?.({ data: { id, reply: { bytes: new Uint8Array([id]) } } })
  }
}

beforeEach(() => {
  FakeWorker.all = []
  vi.resetModules()
  vi.stubGlobal('Worker', FakeWorker)
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const encode = {
  op: 'encode-avif',
  pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) },
  quality: 50,
} as const

it('format requests spread over several workers up to the limit', async () => {
  const { runFormat } = await import('../src/formats/run')
  const replies = [runFormat(encode), runFormat(encode), runFormat(encode)]
  // two workers (the limit); the third request waits on the less busy one
  expect(FakeWorker.all).toHaveLength(2)
  expect(FakeWorker.all.map((w) => w.posted.length).sort()).toEqual([1, 2])
  for (const worker of FakeWorker.all) for (const { id } of worker.posted) worker.answer(id)
  expect((await Promise.all(replies)).map((r) => [...(r as { bytes: Uint8Array }).bytes])).toEqual([
    [1],
    [2],
    [3],
  ])
  // an idle second worker closes after a while; the first is kept
  vi.advanceTimersByTime(10_000)
  expect(FakeWorker.all.map((w) => w.terminated)).toEqual([false, true])
  // a new request goes to the kept worker
  void runFormat(encode)
  expect(FakeWorker.all).toHaveLength(2)
  expect(FakeWorker.all[0]!.posted).toHaveLength(3)
})

it('a worker that could not load a part of its code is replaced for the next request', async () => {
  const { runFormat } = await import('../src/formats/run')
  const refused = runFormat(encode)
  const [first] = FakeWorker.all
  const error = 'Failed to fetch dynamically imported module: /assets/finish-a.js'
  first!.onmessage?.({ data: { id: first!.posted[0]!.id, error } })
  await expect(refused).rejects.toThrow(error)
  expect(first!.terminated).toBe(true)
  void runFormat(encode)
  expect(FakeWorker.all).toHaveLength(2)
})

it('a crashed worker rejects only its own requests', async () => {
  const { runFormat } = await import('../src/formats/run')
  const first = runFormat(encode)
  const second = runFormat(encode)
  const [a, b] = FakeWorker.all
  b!.onerror?.({ message: 'out of memory' })
  await expect(second).rejects.toThrow('out of memory')
  a!.answer(a!.posted[0]!.id)
  await expect(first).resolves.toMatchObject({ bytes: new Uint8Array([1]) })
  expect(b!.terminated).toBe(true)
})
