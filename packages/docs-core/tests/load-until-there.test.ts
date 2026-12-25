// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the page draws by itself is asked for again after a lost connection (docs/spec/quality.md,
// Nothing spins forever): a chart's plot, the preview of a changed style.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadUntilThere } from '../src/editor/load-until-there'

const lost = () => new TypeError('Failed to fetch dynamically imported module: /assets/a.js')

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it.each([
  ['the connection is back', () => window.dispatchEvent(new Event('online'))],
  ['a while has passed', () => vi.advanceTimersByTime(30_000)],
])('a part that did not arrive is asked for again once %s', async (_, back) => {
  const load = vi.fn().mockRejectedValueOnce(lost()).mockResolvedValue('the part')
  const part = loadUntilThere(load, () => true)
  await vi.advanceTimersByTimeAsync(0)
  expect(load).toHaveBeenCalledTimes(1)
  back()
  expect(await part).toBe('the part')
  expect(vi.getTimerCount()).toBe(0)
})

it('nothing is asked for again once it is not wanted', async () => {
  let wanted = true
  const load = vi.fn().mockRejectedValue(lost())
  const part = loadUntilThere(load, () => wanted)
  await vi.advanceTimersByTimeAsync(0)
  wanted = false
  window.dispatchEvent(new Event('online'))
  expect(await part).toBeUndefined()
  expect(load).toHaveBeenCalledTimes(1)
})

it('a part that arrived and failed is not asked for again', async () => {
  const load = vi.fn().mockRejectedValue(new Error('a fault of its own'))
  await expect(loadUntilThere(load, () => true)).rejects.toThrow('a fault of its own')
  expect(load).toHaveBeenCalledTimes(1)
})
