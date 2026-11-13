// SPDX-License-Identifier: Apache-2.0
// Content-aware fill runs in a patch worker of its own; cancelling it terminates the worker
// and leaves the picture as it was (docs/spec/picture-editor.md, Content-aware fill).
import { afterEach, expect, it, vi } from 'vitest'
import { fillSelection } from '../src/patch'
import { boxMask, solid } from './harness'

afterEach(() => vi.unstubAllGlobals())

it('cancelling a fill terminates its worker', async () => {
  const workers: FakeWorker[] = []
  class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null
    onerror = null
    onmessageerror = null
    terminate = vi.fn()
    postMessage = vi.fn(() => queueMicrotask(() => this.onmessage?.({ data: { progress: 0.4 } })))
    constructor() {
      workers.push(this)
    }
  }
  vi.stubGlobal('Worker', FakeWorker)
  const p = solid(20, 20, [10, 20, 30, 255])
  const before = new Uint8ClampedArray(p.data)
  const shares: number[] = []
  const abort = new AbortController()
  const job = fillSelection(p, boxMask(20, 20, [5, 5, 10, 10]), undefined, undefined, (share) => shares.push(share), abort.signal)
  await vi.waitFor(() => expect(shares).toEqual([0.4]))
  abort.abort()
  await expect(job).rejects.toMatchObject({ name: 'AbortError' })
  expect(workers).toHaveLength(1)
  expect(workers[0]!.terminate).toHaveBeenCalledOnce()
  expect(p.data).toEqual(before)
})
