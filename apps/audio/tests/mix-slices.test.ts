// SPDX-License-Identifier: Apache-2.0
// The mix leaves the page free, so a click may land in the middle of it (docs/spec/audio.md,
// Long actions): what it does to the playback and the save being mixed.
import type { AudioDoc, Channels } from '@gladoffice/audio-core'
import { readWav } from '@gladoffice/audio-core'
import { atOnce } from '@gladoffice/platform/slices'
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { Player } from '../src/player'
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
async function openMixed(sound = [ramp(2), ramp(2)], mixed = true) {
  const copied: Float32Array[] = []
  const contexts: { currentTime: number }[] = []
  const Base = globalThis.AudioContext
  vi.stubGlobal(
    'AudioContext',
    class extends Base {
      constructor() {
        super()
        contexts.push(this)
      }
      override createBuffer(channels: number, length: number, rate: number) {
        const buffer = super.createBuffer(channels, length, rate)
        buffer.copyToChannel = (samples: Float32Array) => void copied.push(samples)
        return buffer
      }
    },
  )
  const ctx = await open(soundFile(sound))
  if (mixed) click('toolbar.addTrack')
  return { ctx, copied, contexts }
}
const status = () => ui.host.querySelector('.au-status')

/** Play, and a second of it heard */
async function openPlaying(sound?: Float32Array<ArrayBuffer>[], mixed?: boolean) {
  const opened = await openMixed(sound, mixed)
  click('transport.play')
  await vi.waitFor(() => expect(sources).toHaveLength(1))
  opened.contexts[0]!.currentTime = 1
  return opened
}

it('two changes while playing go on from where the sound was, not from its start', async () => {
  await openPlaying()
  click('track.mute')
  click('track.mute')
  await vi.waitFor(() => expect(sources).toHaveLength(2))
  expect(sources[1]!.started).toEqual([0, 1])
})

it('a seek in the middle of a new mix plays that mix from there', async () => {
  const { copied } = await openPlaying()
  midway = () => ui.handle!.playback!({ action: 'seek', position: 0.5 })
  click('track.mute')
  await vi.waitFor(() => expect(sources).toHaveLength(2))
  expect(sources[1]!.started).toEqual([0, 0.5])
  expect(copied.at(-1)!.every((v) => v === 0)).toBe(true)
})

it.each([true, false])(
  'a long sound already in the player starts again at once (mixed: %s)',
  async (mixed) => {
    const { copied } = await openPlaying([new Float32Array(5_100_000)], mixed)
    const copies = copied.length
    click('transport.loop')
    expect(status()).toBeNull()
    expect(sources).toHaveLength(2)
    expect(sources[1]!.started).toEqual([0, 1])
    // one copy in the player, made in steps: none at the start, none again
    expect(copies).toBe(5)
    expect(copied).toHaveLength(copies)
  },
)

it('Play again before the sound starts takes the Play back', async () => {
  await openMixed()
  const again = vi.fn(() => click('transport.play'))
  midway = again
  click('transport.play')
  await vi.waitFor(() => expect(again).toHaveBeenCalled())
  await vi.waitFor(() => {
    flushSync()
    expect(status()).toBeNull()
  })
  expect(sources).toHaveLength(0)
  // the next one plays
  click('transport.play')
  await vi.waitFor(() => expect(sources).toHaveLength(1))
})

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

it('a long sound is copied to the player in steps', () => {
  const copies: [number, number, number][] = []
  const Base = globalThis.AudioContext
  vi.stubGlobal(
    'AudioContext',
    class extends Base {
      override createBuffer(channels: number, length: number, rate: number) {
        const buffer = super.createBuffer(channels, length, rate)
        buffer.copyToChannel = (part: Float32Array, channel: number, at = 0) =>
          void copies.push([channel, at, part.length])
        return buffer
      }
    },
  )
  const player = new Player()
  const sound = [new Float32Array(2_500_000), new Float32Array(2_500_000)]
  let yields = 0
  for (const _ of player.load(sound, RATE)) yields++
  expect(yields).toBe(6)
  // every frame of both channels once, in order
  for (const channel of [0, 1]) {
    const own = copies.filter(([c]) => c === channel)
    let next = 0
    for (const [, at, length] of own) {
      expect(at).toBe(next)
      next += length
    }
    expect(next).toBe(2_500_000)
  }
  // it is there now: Play starts from it, no second copy
  atOnce(player.load(sound, RATE))
  player.play(sound, RATE, 0)
  expect(copies).toHaveLength(6)
  expect(sources).toHaveLength(1)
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
