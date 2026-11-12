// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { yieldToMain } from '../src/yield-to-main'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('yieldToMain uses scheduler.yield where the browser has it', async () => {
  const yieldFn = vi.fn(() => Promise.resolve())
  vi.stubGlobal('scheduler', { yield: yieldFn })
  await yieldToMain()
  expect(yieldFn).toHaveBeenCalledTimes(1)
})

it('yieldToMain falls back to a new task without scheduler.yield', async () => {
  vi.stubGlobal('scheduler', undefined)
  vi.useFakeTimers()
  let done = false
  void yieldToMain().then(() => (done = true))
  await Promise.resolve()
  expect(done).toBe(false)
  await vi.advanceTimersByTimeAsync(0)
  expect(done).toBe(true)
})
