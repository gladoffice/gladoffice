// SPDX-License-Identifier: Apache-2.0
// Background tabs rest (docs/spec/shell.md, Tabs): behind, Audio keeps playing but stops
// moving the playhead; in front again it follows the sound once more.
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { createFront } from '@gladoffice/platform/front'
import { RATE, click, open, ramp, selectFrames, setup, soundFile, sources, ui } from './harness'

setup()

/** the tab's playing report, with its detail (docs/spec/shell.md, Playback control on the tab) */
const playing = expect.objectContaining({ paused: false })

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
  expect(ctx.onPlaying).toHaveBeenLastCalledWith(true, playing)
  expect(frames.size).toBe(1)
  front.set(false)
  expect(frames.size).toBe(0)
  expect(ctx.onPlaying).toHaveBeenLastCalledWith(true, playing)
  front.set(true)
  expect(frames.size).toBe(1)
})

it("audio behind reports the sound's position to its tab, not the resting playhead", async () => {
  const contexts: { currentTime: number }[] = []
  const Base = globalThis.AudioContext
  vi.stubGlobal(
    'AudioContext',
    class extends Base {
      constructor() {
        super()
        contexts.push(this)
      }
    },
  )
  const front = createFront(true)
  const ctx = await open(soundFile([ramp(2), ramp(2)]), { front: front.signal })
  click('transport.play')
  await vi.waitFor(() => expect(ctx.onPlaying).toHaveBeenLastCalledWith(true, playing))
  front.set(false)
  contexts.at(-1)!.currentTime = 1
  await vi.waitFor(() =>
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(true, expect.objectContaining({ position: 1 })),
  )
})

it('audio that ends behind shows the playhead where it stopped', async () => {
  const front = createFront(true)
  await open(soundFile([ramp(2), ramp(2)]), { front: front.signal })
  const time = () => ui.host.querySelector('.au-time')!.textContent
  const end = () => (sources.at(-1)!.onended as () => void)()
  click('transport.play')
  await vi.waitFor(() => expect(ui.ctx.onPlaying).toHaveBeenLastCalledWith(true, playing))
  front.set(false)
  end()
  front.set(true)
  flushSync()
  expect(time()).toBe('0:02.000')
  // a selection played once stops at its end
  selectFrames(RATE / 4, RATE)
  click('transport.play')
  await vi.waitFor(() => expect(ui.ctx.onPlaying).toHaveBeenLastCalledWith(true, playing))
  front.set(false)
  end()
  front.set(true)
  flushSync()
  expect(time()).toBe('0:01.000')
  // the sound ended: the tab's speaker goes and nothing is left to resume
  expect(ui.ctx.onPlaying).toHaveBeenLastCalledWith(false)
})
