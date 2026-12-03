// SPDX-License-Identifier: Apache-2.0
// Background tabs rest (docs/spec/shell.md, Tabs): behind, Audio keeps playing but stops
// moving the playhead; in front again it follows the sound once more.
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { createFront } from '@gladoffice/platform/front'
import { click, open, ramp, setup, soundFile } from './harness'

setup()

it('audio rests behind: the playhead stops while the sound plays on', async () => {
  const frames = new Map<number, FrameRequestCallback>()
  let next = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++next, callback)
    return next
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id))
  const front = createFront(true)
  const ctx = await open(soundFile([ramp(2), ramp(2)]), { front: front.signal })
  click('transport.play')
  flushSync()
  expect(ctx.onPlaying).toHaveBeenLastCalledWith(true)
  expect(frames.size).toBe(1)
  front.set(false)
  expect(frames.size).toBe(0)
  expect(ctx.onPlaying).toHaveBeenLastCalledWith(true)
  front.set(true)
  expect(frames.size).toBe(1)
})
