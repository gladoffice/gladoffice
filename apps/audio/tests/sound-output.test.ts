// SPDX-License-Identifier: Apache-2.0
// No sound output (docs/spec/audio.md, the transport row): Firefox without an output device
// never settles resume(), and the clock stands still.
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { AudioDoc } from '@gladoffice/audio-core'
import { AudioController } from '../src/controller.svelte'
import { Player } from '../src/player'
import { click, open, ramp, RATE, setup, soundFile, ui } from './harness'

setup()

it("a preview's missing output leaves a Play that came after it alone, and says nothing", async () => {
  const Base = globalThis.AudioContext
  vi.stubGlobal(
    'AudioContext',
    class extends Base {
      override resume = () => new Promise<void>(() => {})
    },
  )
  const none = () => {}
  const doc = AudioDoc.fromChannels([ramp(20)], RATE, 'A')
  const controller = new AudioController(doc, none, none, async () => null)
  await controller.play()
  controller.pause()
  vi.useFakeTimers()
  try {
    await controller.previewSound('coin')
    await vi.advanceTimersByTimeAsync(4000)
    await controller.play()
    await vi.advanceTimersByTimeAsync(1500)
    expect(controller.playing).toBe(true)
    // nor after a pause: the newest sound asked for is the document's
    controller.pause()
    await vi.advanceTimersByTimeAsync(1000)
    expect(controller.message).toBe('')
    // on its own, it says so
    await controller.previewSound('coin')
    await vi.advanceTimersByTimeAsync(5000)
    await vi.waitFor(() => expect(controller.message).toContain('could not open a sound output'))
  } finally {
    vi.useRealTimers()
    controller.dispose()
  }
})

it('a Play asks the sound output to open once, in the press when it mixes first', () => {
  const resume = vi.fn(async () => {})
  const Base = globalThis.AudioContext
  vi.stubGlobal(
    'AudioContext',
    class extends Base {
      override resume = resume
    },
  )
  const player = new Player()
  player.play([ramp(1)], RATE, 0)
  expect(resume).toHaveBeenCalledTimes(1)
  // the press wakes it, the mix is copied, then it plays
  player.wake()
  player.play([ramp(1)], RATE, 0)
  expect(resume).toHaveBeenCalledTimes(2)
  // a later Play asks again: the output may have gone meanwhile
  player.play([ramp(1)], RATE, 0)
  expect(resume).toHaveBeenCalledTimes(3)
  player.dispose()
})

it('Play without a sound output stops after 5 s and says so, until the next Play', async () => {
  let opens = false
  const Base = globalThis.AudioContext
  vi.stubGlobal(
    'AudioContext',
    class extends Base {
      override resume = () => (opens ? Promise.resolve() : new Promise<void>(() => {}))
    },
  )
  const ctx = await open(soundFile([ramp(2), ramp(2)]))
  const words = 'The browser could not open a sound output.'
  const playing = () => vi.mocked(ctx.onPlaying!).mock.lastCall?.[0]
  vi.useFakeTimers()
  try {
    click('transport.play')
    flushSync()
    expect(playing()).toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    await vi.waitFor(() => {
      flushSync()
      expect(ui.host.textContent).toContain(words)
    })
    // paused where it began: the tab's control can go on from there
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(false, expect.objectContaining({ paused: true }))
    opens = true
    click('transport.play')
    flushSync()
    expect(ui.host.textContent).not.toContain(words)
    await vi.advanceTimersByTimeAsync(5000)
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(true, expect.objectContaining({ paused: false }))
  } finally {
    vi.useRealTimers()
  }
})
