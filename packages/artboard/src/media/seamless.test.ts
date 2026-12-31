// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A looping built-in sound played by Web Audio (docs/spec/living-photo.md, 4.5): when the
// element's own sound is taken away, and when it is not.
import { afterEach, expect, it, vi } from 'vitest'
import { encodeWav } from '@gladoffice/music-core/wav'
import { seamlessLoop } from './seamless'

/** a player whose state the test sets */
function player() {
  const el = document.createElement('audio')
  let paused = true
  Object.defineProperty(el, 'paused', { get: () => paused })
  return Object.assign(el, {
    set(next: boolean) {
      paused = next
      el.dispatchEvent(new Event(next ? 'pause' : 'playing'))
    },
  })
}

function audio(resume: () => Promise<void> = async () => undefined) {
  const nodes: {
    loop: boolean
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
  }[] = []
  const gain = { gain: { value: 1 }, connect: vi.fn() }
  const silent = { gain: { value: 1 }, connect: vi.fn() }
  const gains = [gain, silent]
  const taken = vi.fn(() => ({ connect: vi.fn() }))
  const close = vi.fn(async () => undefined)
  let samples = new Float32Array(0)
  vi.stubGlobal(
    'AudioContext',
    class {
      destination = {}
      resume = resume
      close = close
      createMediaElementSource = taken
      createGain = () => gains.shift()
      createBuffer(_: number, length: number, rate: number) {
        samples = new Float32Array(length)
        return { duration: length / rate, getChannelData: () => samples }
      }
      createBufferSource() {
        const node = { loop: false, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }
        nodes.push(node)
        return node
      }
    },
  )
  return { nodes, gain, silent, taken, close, samples: () => samples }
}

const WAV = encodeWav([Float32Array.of(0, 0.5, -0.5, 0.25)], 22_050, 16, { ICMT: 'mark' })
const read = async () => WAV.slice().buffer
const settled = () => new Promise((r) => setTimeout(r, 0))

afterEach(() => vi.unstubAllGlobals())

it('the samples themselves repeat while the player plays, at its volume and mute', async () => {
  const web = audio()
  const el = player()
  const end = seamlessLoop(el, read)
  expect(web.taken).not.toHaveBeenCalled()
  el.volume = 0.5
  el.set(false)
  await settled()
  // the file's four samples only: not its mark
  expect(web.samples()).toHaveLength(4)
  expect(web.samples()[1]).toBeCloseTo(0.5, 3)
  expect(web.taken).toHaveBeenCalledWith(el)
  expect(web.silent.gain.value).toBe(0)
  expect(web.nodes).toHaveLength(1)
  expect(web.nodes[0]!.loop).toBe(true)
  expect(web.gain.gain.value).toBe(0.5)
  el.muted = true
  el.dispatchEvent(new Event('volumechange'))
  expect(web.gain.gain.value).toBe(0)
  // the player starting over is no new start here
  el.dispatchEvent(new Event('playing'))
  expect(web.nodes).toHaveLength(1)
  el.set(true)
  expect(web.nodes[0]!.stop).toHaveBeenCalled()
  el.set(false)
  await settled()
  expect(web.nodes).toHaveLength(2)
  end()
  expect(web.nodes[1]!.stop).toHaveBeenCalled()
  expect(web.close).toHaveBeenCalled()
})

it('the player is heard as it is where Web Audio cannot start or the file cannot be read', async () => {
  const waiting = audio(() => new Promise(() => undefined))
  const el = player()
  seamlessLoop(el, read)
  el.set(false)
  await settled()
  expect(waiting.taken).not.toHaveBeenCalled()

  const unread = audio()
  const other = player()
  seamlessLoop(other, () => Promise.reject(new Error('file://')))
  other.set(false)
  await settled()
  expect(unread.taken).not.toHaveBeenCalled()
})
