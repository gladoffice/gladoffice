// SPDX-License-Identifier: Apache-2.0
// The mix leaves the page free, so a click may land in the middle of it (docs/spec/audio.md,
// Long actions): what it does to the playback and the save being mixed.
import type { AudioDoc, Channels } from '@gladoffice/audio-core'
import { readWav } from '@gladoffice/audio-core'
import { expect, it, vi } from 'vitest'
import { click, open, ramp, RATE, setup, soundFile, sources, ui } from './harness'

/** runs once, in the middle of the next mix */
let midway: (() => void) | undefined
vi.mock('@gladoffice/audio-core', async (original) => {
  const core = await original<typeof import('@gladoffice/audio-core')>()
  return {
    ...core,
    mixSteps: (doc: AudioDoc) => {
      const steps = core.mixSteps(doc)
      return (function* (): Generator<void, Channels> {
        yield
        midway?.()
        midway = undefined
        return yield* steps
      })()
    },
  }
})

setup()

/** a sound with a second, empty track, so that Play and a save must mix */
async function openMixed() {
  const copied: Float32Array[] = []
  const Base = globalThis.AudioContext
  vi.stubGlobal(
    'AudioContext',
    class extends Base {
      override createBuffer(channels: number, length: number, rate: number) {
        const buffer = super.createBuffer(channels, length, rate)
        buffer.copyToChannel = (samples: Float32Array) => void copied.push(samples)
        return buffer
      }
    },
  )
  const ctx = await open(soundFile([ramp(2), ramp(2)]))
  click('toolbar.addTrack')
  return { ctx, copied }
}
const status = () => ui.host.querySelector('.au-status')

it('a Stop in the middle of the mix wins: nothing plays', async () => {
  await openMixed()
  const stop = vi.fn(() => click('transport.stop'))
  midway = stop
  click('transport.play')
  await vi.waitFor(() => expect(stop).toHaveBeenCalled())
  await vi.waitFor(() => expect(status()).toBeNull())
  expect(sources).toHaveLength(0)
})

it('an edit in the middle of the mix is heard', async () => {
  const { copied } = await openMixed()
  midway = () => click('track.mute')
  click('transport.play')
  await vi.waitFor(() => expect(sources).toHaveLength(1))
  expect(copied[0]).toHaveLength(2 * RATE)
  expect(copied[0]!.every((v) => v === 0)).toBe(true)
})

it('a save has the sound as it was when its mix began; an edit made meanwhile stays unsaved', async () => {
  const { ctx } = await openMixed()
  midway = () => click('track.mute')
  const file = await ui.handle!.save({ format: 'wav24' })
  expect(readWav(file.bytes).channels[0]![500]).toBeCloseTo(ramp(1)[500]!, 4)
  ui.handle!.saved!(file)
  expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
})

it('Cancel in the middle of the mix stops the save', async () => {
  await openMixed()
  midway = () => click('toolbar.cancelTask')
  await expect(ui.handle!.save({ format: 'wav24' })).rejects.toMatchObject({ name: 'AbortError' })
})
