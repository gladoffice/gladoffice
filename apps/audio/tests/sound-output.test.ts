// SPDX-License-Identifier: Apache-2.0
// No sound output (docs/spec/audio.md, the transport row): Firefox without an output device
// never settles resume(), and the clock stands still.
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { click, open, ramp, setup, soundFile, ui } from './harness'

setup()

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
