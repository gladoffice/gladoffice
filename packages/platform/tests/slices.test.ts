// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { atOnce, inSlices } from '../src/slices'

/** `count` steps of about 5 ms each */
function* work(count: number, seen: number[] = []): Generator<void, string> {
  for (let i = 0; i < count; i++) {
    const end = performance.now() + 5
    while (performance.now() < end);
    seen.push(i)
    yield
  }
  return 'done'
}

it('inSlices lets other tasks run between slices and returns the result', async () => {
  const seen: number[] = []
  const at: number[] = []
  let running = true
  const other = () => {
    at.push(seen.length)
    if (running) setTimeout(other, 0)
  }
  setTimeout(other, 0)
  expect(await inSlices(work(20, seen))).toBe('done')
  running = false
  expect(seen).toHaveLength(20)
  expect(at.some((n) => n > 0 && n < 20)).toBe(true)
})

it('inSlices stops at the next slice once aborted', async () => {
  const seen: number[] = []
  const abort = new AbortController()
  const run = inSlices(work(1000, seen), abort.signal)
  setTimeout(() => abort.abort(new Error('stopped')), 0)
  await expect(run).rejects.toThrow('stopped')
  expect(seen.length).toBeLessThan(1000)
})

it('atOnce runs every step in one go', () => {
  expect(atOnce(work(3))).toBe('done')
})
