// SPDX-License-Identifier: Apache-2.0
// Content-aware fill and the Patch tool run in a patch worker of their own; cancelling one
// terminates the worker and leaves the picture as it was (docs/spec/picture-editor.md,
// Content-aware fill, Patch).
import { afterEach, expect, it, vi } from 'vitest'
import { patchFrom } from '../src/clone'
import { fillSelection, patchSelection } from '../src/patch'
import type { Pixels } from '../src/pixels'
import { boxMask, solid } from './harness'

afterEach(() => vi.unstubAllGlobals())

/** a worker that reports 40 % and then waits; every one made is kept */
function fakeWorkers() {
  const workers: FakeWorker[] = []
  class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null
    onerror = null
    onmessageerror = null
    terminate = vi.fn()
    sent: unknown[] = []
    postMessage = vi.fn((message: unknown) => {
      this.sent.push(message)
      queueMicrotask(() => this.onmessage?.({ data: { progress: 0.4 } }))
    })
    constructor() {
      workers.push(this)
    }
  }
  vi.stubGlobal('Worker', FakeWorker)
  return workers
}

/** a picture with noise in it, so any slip of a pixel shows */
function noisy(width: number, height: number): Pixels {
  const p = solid(width, height, [0, 0, 0, 255])
  let seed = 7
  for (let i = 0; i < p.data.length; i++) if (i % 4 !== 3) p.data[i] = seed = (seed * 1103515245 + 12345) % 251
  return p
}

it('cancelling a fill terminates its worker', async () => {
  const workers = fakeWorkers()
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

it('cancelling a patch terminates its worker', async () => {
  const workers = fakeWorkers()
  const p = solid(20, 20, [10, 20, 30, 255])
  const before = new Uint8ClampedArray(p.data)
  const shares: number[] = []
  const abort = new AbortController()
  const job = patchSelection(p, boxMask(20, 20, [5, 5, 10, 10]), 0, 8, undefined, (share) => shares.push(share), abort.signal)
  await vi.waitFor(() => expect(shares).toEqual([0.4]))
  // the Patch tool's blend, with the source (0, 8) away
  expect(workers[0]!.sent[0]).toMatchObject({ shift: [0, 8] })
  abort.abort()
  await expect(job).rejects.toMatchObject({ name: 'AbortError' })
  expect(workers).toHaveLength(1)
  expect(workers[0]!.terminate).toHaveBeenCalledOnce()
  expect(p.data).toEqual(before)
})

it('the patch blend reports the share done after each sweep, up to 1', () => {
  const p = noisy(64, 48)
  const shares: number[] = []
  patchFrom(p, boxMask(64, 48, [10, 10, 40, 30]), 12, 10, (share) => shares.push(share))
  expect(shares.length).toBeGreaterThan(10)
  for (let i = 1; i < shares.length; i++) expect(shares[i]).toBeGreaterThanOrEqual(shares[i - 1]!)
  expect(shares[0]).toBeGreaterThan(0)
  expect(shares.at(-1)).toBeCloseTo(1, 10)
})

it('a patch of the cropped area matches the patch of the whole picture', async () => {
  // the blend in the page, as the worker runs it
  const blend = async (picture: Pixels, mask: Uint8Array, [dx, dy]: [number, number]) => {
    patchFrom(picture, mask, dx, dy)
    return picture.data
  }
  const cases: [number[], number, number][] = [
    [[20, 15, 35, 30], 18, -9],
    // at the picture's edges, the source off the picture and clamped
    [[0, 0, 12, 10], -30, 40],
    [[50, 38, 64, 48], 25, 3],
  ]
  for (const [box, dx, dy] of cases) {
    const whole = noisy(64, 48)
    const mask = boxMask(64, 48, box)
    // a soft edge: half selected
    for (let y = box[1]!; y < box[3]!; y++) mask[y * 64 + box[0]!] = 128
    patchFrom(whole, mask, dx, dy)
    const cropped = noisy(64, 48)
    expect(await patchSelection(cropped, mask, dx, dy, blend)).toBe(true)
    expect(cropped.data).toEqual(whole.data)
  }
  expect(await patchSelection(noisy(8, 8), new Uint8Array(64), 1, 1, blend)).toBe(false)
})
