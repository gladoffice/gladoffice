// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { nextPaint, yieldToMain } from '../src/yield-to-main'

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
  // a hidden tab holds timers back to about one a second: it needs none
  vi.useFakeTimers()
  let done = false
  const yielded = yieldToMain().then(() => (done = true))
  await Promise.resolve()
  expect(done).toBe(false)
  await yielded
  expect(vi.getTimerCount()).toBe(0)
})

it('nextPaint resolves in a task after the next animation frame', async () => {
  vi.useFakeTimers()
  let frame: FrameRequestCallback | undefined
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frame = callback
    return 1
  })
  let done = false
  void nextPaint().then(() => (done = true))
  await vi.advanceTimersByTimeAsync(0)
  // nothing before the frame: the busy state set before the call has not painted yet
  expect(done).toBe(false)
  frame!(0)
  await Promise.resolve()
  expect(done).toBe(false)
  // the task after the frame runs once the frame has painted
  await vi.advanceTimersByTimeAsync(0)
  expect(done).toBe(true)
})

it('nextPaint falls back to a timer where no frame comes (hidden page)', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', () => 1)
  let done = false
  void nextPaint().then(() => (done = true))
  await vi.advanceTimersByTimeAsync(99)
  expect(done).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(done).toBe(true)
})
