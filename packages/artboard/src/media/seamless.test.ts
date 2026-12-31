// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A looping built-in sound played by Web Audio (docs/spec/living-photo.md, 4.5): when the samples
// are heard, and when the element is.
import { afterEach, expect, it, vi } from 'vitest'
import { encodeWav } from '@gladoffice/music-core/wav'
import { seamlessLoop } from './seamless'

const WAV = encodeWav([Float32Array.of(0, 0.5, -0.5, 0.25)], 22_050, 16, { ICMT: 'mark' })
const settled = () => new Promise((r) => setTimeout(r, 0))

/** a player with its loop, in a browser whose Web Audio starts as `resume` does */
function player(resume = async () => {}, read = async () => WAV.slice().buffer) {
  const el = document.createElement('audio')
  const nodes: { loop: boolean; start: () => void; stop: () => void }[] = []
  const gain = () => ({ gain: { value: 1 }, connect: vi.fn() })
  const web = { own: gain(), out: gain(), nodes, samples: new Float32Array(0) }
  const gains = [web.own, web.out]
  const calls = { taken: vi.fn(() => gain()), suspend: vi.fn(), close: vi.fn() }
  vi.stubGlobal(
    'AudioContext',
    class {
      resume = resume
      suspend = calls.suspend
      close = calls.close
      createMediaElementSource = calls.taken
      createGain = () => gains.shift()
      createBuffer(_: number, length: number, rate: number) {
        web.samples = new Float32Array(length)
        return { duration: length / rate, getChannelData: () => web.samples }
      }
      createBufferSource() {
        nodes.push({ loop: false, start: vi.fn(), stop: vi.fn(), ...{ connect: vi.fn() } })
        return nodes.at(-1)
      }
    },
  )
  const end = seamlessLoop(el, read)
  const on = async (type: string) => {
    el.dispatchEvent(new Event(type))
    await settled()
  }
  return { el, end, on, ...web, ...calls, samples: () => web.samples }
}

afterEach(() => vi.unstubAllGlobals())

it('the samples themselves repeat while the player plays, at its volume and mute', async () => {
  const p = player()
  p.el.volume = 0.5
  await p.on('playing')
  // the file's four samples only: not its mark
  expect(p.samples()).toHaveLength(4)
  expect(p.samples()[1]).toBeCloseTo(0.5, 3)
  expect(p.own.gain.value).toBe(0)
  expect(p.nodes).toMatchObject([{ loop: true }])
  expect(p.out.gain.value).toBe(0.5)
  p.el.muted = true
  await p.on('volumechange')
  expect(p.out.gain.value).toBe(0)
  // the player starting over is no new start here
  await p.on('seeked')
  await p.on('playing')
  expect(p.nodes).toHaveLength(1)
  expect(p.nodes[0]!.stop).not.toHaveBeenCalled()
  p.end()
  expect(p.nodes[0]!.stop).toHaveBeenCalled()
  expect(p.close).toHaveBeenCalled()
})

it('a pause, as when its slide is left, stops all it started; the next start goes on', async () => {
  const p = player()
  await p.on('playing')
  await p.on('pause')
  expect(p.nodes[0]!.stop).toHaveBeenCalled()
  expect(p.suspend).toHaveBeenCalled()
  await p.on('playing')
  expect(p.nodes).toHaveLength(2)
  expect(p.taken).toHaveBeenCalledTimes(1)
})

it('moved or at another speed, the player itself is heard', async () => {
  const p = player()
  await p.on('playing')
  p.el.currentTime = 3
  await p.on('seeked')
  expect(p.nodes[0]!.stop).toHaveBeenCalled()
  expect(p.own.gain.value).toBe(1)
  await p.on('playing')
  expect(p.own.gain.value).toBe(0)
  p.el.playbackRate = 2
  await p.on('ratechange')
  await p.on('playing')
  expect(p.own.gain.value).toBe(1)
  expect(p.nodes).toHaveLength(2)
})

it('the player is heard as it is where Web Audio cannot start or the file cannot be read', async () => {
  const waiting = player(() => new Promise(() => undefined))
  await waiting.on('playing')
  expect(waiting.taken).not.toHaveBeenCalled()
  const unread = player(undefined, () => Promise.reject(new Error('file://')))
  await unread.on('playing')
  expect(unread.taken).not.toHaveBeenCalled()
})
