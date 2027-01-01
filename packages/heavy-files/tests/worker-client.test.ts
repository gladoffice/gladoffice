// SPDX-License-Identifier: Apache-2.0
// The page's side of a model worker (speech to text, translation): when the worker ends.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { workerClient, type WorkerReply } from '../src/worker-client'

class StandIn {
  stopped = false
  onmessage: (event: { data: WorkerReply<number> }) => void = () => {}
  postMessage() {}
  terminate() {
    this.stopped = true
  }
}
const workers: StandIn[] = []
const client = () =>
  workerClient<number, WorkerReply<number>>(() => {
    const worker = new StandIn()
    workers.push(worker)
    return worker as unknown as Worker
  }, 'failed')

beforeEach(() => {
  vi.useFakeTimers()
  workers.length = 0
})
afterEach(() => vi.useRealTimers())

it('the worker ends after two and a half minutes with no request, and the next request starts another', async () => {
  const ask = client()
  const first = ask({})
  // a long job is not idle
  vi.advanceTimersByTime(600_000)
  expect(workers[0]!.stopped).toBe(false)
  workers[0]!.onmessage({ data: { type: 'result', id: 1 } })
  await first
  vi.advanceTimersByTime(149_000)
  const second = ask({})
  vi.advanceTimersByTime(149_000)
  workers[0]!.onmessage({ data: { type: 'result', id: 2 } })
  await second
  vi.advanceTimersByTime(149_000)
  expect(workers[0]!.stopped).toBe(false)
  vi.advanceTimersByTime(1_000)
  expect(workers[0]!.stopped).toBe(true)
  void ask({})
  expect(workers).toHaveLength(2)
})

it('a cancelled request leaves the worker idle too', async () => {
  const ask = client()
  const cancel = new AbortController()
  const asked = ask({}, { signal: cancel.signal })
  cancel.abort()
  await expect(asked).rejects.toMatchObject({ name: 'AbortError' })
  expect(workers[0]!.stopped).toBe(false)
  vi.advanceTimersByTime(150_000)
  expect(workers[0]!.stopped).toBe(true)
})
