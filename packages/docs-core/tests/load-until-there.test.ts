// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the page draws by itself is asked for again after a lost connection (docs/spec/quality.md,
// Nothing spins forever): a chart's plot, the preview of a changed style.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadUntilThere } from '../src/editor/load-until-there'

const open = () => new AbortController().signal
const show = (visible: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: !visible })
  document.dispatchEvent(new Event('visibilitychange'))
}
const lost = () => new TypeError('Failed to fetch dynamically imported module: /assets/a.js')

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it.each([
  ['the connection is back', () => window.dispatchEvent(new Event('online'))],
  ['a while has passed', () => vi.advanceTimersByTime(30_000)],
])('a part that did not arrive is asked for again once %s', async (_, back) => {
  const load = vi.fn().mockRejectedValueOnce(lost()).mockResolvedValue('the part')
  const part = loadUntilThere(load, open())
  await vi.advanceTimersByTimeAsync(0)
  expect(load).toHaveBeenCalledTimes(1)
  back()
  expect(await part).toBe('the part')
  expect(vi.getTimerCount()).toBe(0)
})

it('nothing is asked for again once it is not wanted', async () => {
  const closed = new AbortController()
  const load = vi.fn().mockRejectedValue(lost())
  const part = loadUntilThere(load, closed.signal)
  await vi.advanceTimersByTimeAsync(0)
  closed.abort()
  expect(await part).toBeUndefined()
  expect(vi.getTimerCount()).toBe(0)
  window.dispatchEvent(new Event('online'))
  expect(load).toHaveBeenCalledTimes(1)
})

it('the parts share one timer that slows down and ends, and a hidden page asks nothing', async () => {
  const closed = new AbortController()
  const load = vi.fn().mockRejectedValue(lost())
  const parts = [load, load].map((each) => loadUntilThere(each, closed.signal))
  await vi.advanceTimersByTimeAsync(0)
  let asked = 2
  for (const pause of [30_000, 60_000, 120_000]) {
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(pause - 1)
    expect(load).toHaveBeenCalledTimes(asked)
    await vi.advanceTimersByTimeAsync(1)
    expect(load).toHaveBeenCalledTimes((asked += 2))
  }
  expect(vi.getTimerCount()).toBe(0)
  show(false)
  window.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(600_000)
  expect(load).toHaveBeenCalledTimes(asked)
  show(true)
  await vi.advanceTimersByTimeAsync(0)
  expect(load).toHaveBeenCalledTimes((asked += 2))
  // hidden in the middle of a pause
  show(false)
  await vi.advanceTimersByTimeAsync(600_000)
  expect(load).toHaveBeenCalledTimes(asked)
  show(true)
  closed.abort()
  expect(await Promise.all(parts)).toEqual([undefined, undefined])
  expect(vi.getTimerCount()).toBe(0)
})

it('a part that arrived and failed is not asked for again', async () => {
  const load = vi.fn().mockRejectedValue(new Error('a fault of its own'))
  await expect(loadUntilThere(load, open())).rejects.toThrow('a fault of its own')
  expect(load).toHaveBeenCalledTimes(1)
})
