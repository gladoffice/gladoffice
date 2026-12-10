// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { batchLimit, mapLimited, workerCount } from '../src/map-limited.mjs'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

describe('mapLimited', () => {
  it('results come in the input order', async () => {
    const started: number[] = []
    const results = await mapLimited([30, 1, 20, 2, 10], 3, async (ms, index) => {
      started.push(index)
      await wait(ms)
      return ms * 10
    })
    expect(results).toEqual([300, 10, 200, 20, 100])
    expect(started).toEqual([0, 1, 2, 3, 4])
  })

  it('no more than the limit run at once', async () => {
    let running = 0
    let most = 0
    await mapLimited([5, 1, 4, 2, 3, 0, 6], 3, async (ms) => {
      most = Math.max(most, ++running)
      await wait(ms)
      running--
    })
    expect(most).toBe(3)
  })

  it('a throw stops new starts', async () => {
    const started: number[] = []
    await expect(
      mapLimited([1, 2, 3, 4], 1, async (value) => {
        started.push(value)
        if (value === 2) throw new Error('two')
        return value
      }),
    ).rejects.toThrow('two')
    expect(started).toEqual([1, 2])
  })

  it('an aborted signal starts nothing more', async () => {
    const cancel = new AbortController()
    const started: number[] = []
    const results = await mapLimited(
      [1, 2, 3, 4, 5],
      2,
      async (value) => {
        started.push(value)
        if (value === 2) cancel.abort()
        await wait(2)
        return value
      },
      { signal: cancel.signal },
    )
    // the two running ones finish; nothing after them starts
    expect(started).toEqual([1, 2])
    expect(results).toEqual([1, 2, undefined, undefined, undefined])
  })

  it('an empty list runs nothing', async () => {
    expect(await mapLimited([], 4, async () => 1)).toEqual([])
  })

  it('a limit that is not a number runs one at a time', async () => {
    expect(await mapLimited([1, 2], Number.NaN, async (v) => v)).toEqual([1, 2])
    expect(await mapLimited([1, 2], 0, async (v) => v)).toEqual([1, 2])
  })

  it('the weights in flight stay within the budget and a heavier item runs alone', async () => {
    let weight = 0
    let most = 0
    const alone: number[] = []
    let running = 0
    const results = await mapLimited(
      [30, 30, 30, 150, 10, 10],
      4,
      async (w, index) => {
        weight += w
        most = Math.max(most, weight)
        if (w > 100 && ++running === 1) alone.push(index)
        else running++
        await wait(5)
        running--
        weight -= w
        return index
      },
      { weigh: (w) => w, budget: 100 },
    )
    expect(results).toEqual([0, 1, 2, 3, 4, 5])
    expect(most).toBeLessThanOrEqual(150)
    // the heavy item ran with nothing beside it
    expect(alone).toEqual([3])
  })
})

it("one worker count serves every pool: OCR's pages keep a core and a quarter of the memory", () => {
  // OCR (packages/ocr ocrPoolSize): cores − 1, a quarter of the memory at 160 MB a worker
  const ocr = (pages: number, cores: number | undefined, memoryGb: number | undefined) =>
    workerCount({
      jobs: pages,
      cores: cores || 2,
      spareCores: 1,
      memoryGb,
      memoryShare: 1 / 4,
      jobMb: 160,
    })
  expect(ocr(10, 20, 8)).toBe(4)
  expect(ocr(10, 4, 8)).toBe(3)
  expect(ocr(2, 20, 8)).toBe(2)
  expect(ocr(10, 20, 2)).toBe(3)
  expect(ocr(10, 20, undefined)).toBe(2)
  expect(ocr(10, undefined, 8)).toBe(1)
  expect(ocr(10, 1, 8)).toBe(1)
})

it('the batch limit is half the cores, at most 4, and fits the memory', () => {
  expect(batchLimit(20, 8)).toBe(4)
  expect(batchLimit(4, 8)).toBe(2)
  expect(batchLimit(1, 8)).toBe(1)
  expect(batchLimit(16, 2)).toBe(1)
  expect(batchLimit(16, 4)).toBe(2)
  // unknown memory (Firefox, Safari): 2, as a phone may be one of them
  expect(batchLimit(16, undefined)).toBe(2)
  expect(batchLimit(0, 0.5)).toBe(1)
})
