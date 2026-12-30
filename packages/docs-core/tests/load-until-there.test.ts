// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the page draws by itself is asked for again after a lost connection (docs/spec/quality.md,
// Nothing spins forever): a chart's plot, the preview of a changed style.
import { afterEach, expect, it, vi } from 'vitest'
import { loadUntilThere } from '../src/editor/load-until-there'

const settled = () => new Promise((resolve) => setTimeout(resolve))
const open = () => new AbortController().signal
const show = (visible: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: !visible })
  document.dispatchEvent(new Event('visibilitychange'))
}
const lost = () => new TypeError('Failed to fetch dynamically imported module: /assets/a.js')

afterEach(() => void Reflect.deleteProperty(document, 'hidden'))

it.each([
  ['the connection is back', () => window.dispatchEvent(new Event('online'))],
  ['the page is shown again', () => show(true)],
])('a part that did not arrive is asked for again once %s', async (_, back) => {
  const load = vi.fn().mockRejectedValueOnce(lost()).mockResolvedValue('the part')
  const part = loadUntilThere(load, open())
  await settled()
  expect(load).toHaveBeenCalledTimes(1)
  back()
  expect(await part).toBe('the part')
})

it('nothing is asked for again once it is not wanted', async () => {
  const closed = new AbortController()
  const load = vi.fn().mockRejectedValue(lost())
  const part = loadUntilThere(load, closed.signal)
  await settled()
  closed.abort()
  expect(await part).toBeUndefined()
  window.dispatchEvent(new Event('online'))
  expect(load).toHaveBeenCalledTimes(1)
})

it('a hidden page asks nothing until it is shown', async () => {
  const load = vi.fn().mockRejectedValueOnce(lost()).mockResolvedValue('the part')
  const part = loadUntilThere(load, open())
  await settled()
  show(false)
  window.dispatchEvent(new Event('online'))
  await settled()
  expect(load).toHaveBeenCalledTimes(1)
  show(true)
  expect(await part).toBe('the part')
})

it('a part that arrived and failed is not asked for again', async () => {
  const load = vi.fn().mockRejectedValue(new Error('a fault of its own'))
  await expect(loadUntilThere(load, open())).rejects.toThrow('a fault of its own')
  expect(load).toHaveBeenCalledTimes(1)
})
