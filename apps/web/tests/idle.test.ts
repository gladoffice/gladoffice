// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Input rest (docs/spec/quality.md, Recovery copies): what a recovery copy waits for.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let idle: typeof import('../src/idle')
/** input rests after 3 s with no key and no held pointer (the spec's value) */
const INPUT_REST_MS = 3000

const pointer = (type: string, pointerId = 1) => Object.assign(new Event(type), { pointerId })

/** whether input has rested by now: the wait resolves within a turn of the event loop */
async function rested(): Promise<boolean> {
  let done = false
  void idle.whenInputRests(60_000).then(() => (done = true))
  await vi.advanceTimersByTimeAsync(0)
  return done
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  idle = await import('../src/idle')
})
afterEach(() => {
  vi.useRealTimers()
})

it('input in an editor frame counts, and a release outside the window ends a held pointer', async () => {
  const shell = new EventTarget()
  const frame = new EventTarget()
  idle.watchInput(shell)
  idle.watchInput(frame)
  expect(await rested()).toBe(true)
  // a key in the frame: 3 s without another
  frame.dispatchEvent(new Event('keydown'))
  expect(await rested()).toBe(false)
  await vi.advanceTimersByTimeAsync(INPUT_REST_MS)
  expect(await rested()).toBe(true)
  // a pointer held in the frame keeps input going, whatever the shell does
  frame.dispatchEvent(pointer('pointerdown'))
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await rested()).toBe(false)
  // its release starts the 3 s again
  frame.dispatchEvent(pointer('pointerup'))
  await vi.advanceTimersByTimeAsync(INPUT_REST_MS - 100)
  expect(await rested()).toBe(false)
  await vi.advanceTimersByTimeAsync(100)
  expect(await rested()).toBe(true)
  // released outside the window: the frame's window loses focus, the pointer is not held
  frame.dispatchEvent(pointer('pointerdown', 2))
  frame.dispatchEvent(new Event('blur'))
  await vi.advanceTimersByTimeAsync(INPUT_REST_MS)
  expect(await rested()).toBe(true)
})

it('a wait for input to rest ends at its limit under continuous input', async () => {
  let done = false
  idle.noteInput()
  void idle.whenInputRests(15_000).then(() => (done = true))
  for (let second = 0; second < 14; second++) {
    idle.noteInput()
    await vi.advanceTimersByTimeAsync(1000)
  }
  expect(done).toBe(false)
  await vi.advanceTimersByTimeAsync(1000)
  expect(done).toBe(true)
})
