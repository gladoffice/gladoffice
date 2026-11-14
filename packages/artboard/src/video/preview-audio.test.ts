// SPDX-License-Identifier: Apache-2.0
// Sound in the timeline's preview (docs/spec/video.md, 3).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AudioClip } from '../types'
import { clipGain, clipParts, previewAudio } from './preview-audio'

const clip = (over: Partial<AudioClip>): AudioClip => ({
  id: 'c',
  track: 'music',
  src: 'applause',
  name: 'c',
  start: 1000,
  duration: 3000,
  ...over,
})

describe('preview audio', () => {
  it('clips play from the playhead, a playing clip part way in', () => {
    const parts = (from: number, c: AudioClip, len = 10_000) =>
      clipParts([c], from, () => len).map((p) => [p.when, p.offset, p.duration])
    expect(parts(0, clip({}))).toEqual([[1000, 0, 3000]])
    expect(parts(2500, clip({ offset: 200 }))).toEqual([[0, 1700, 1500]])
    expect(parts(4000, clip({}))).toEqual([])
    // a looped clip repeats its source (after its offset) to fill its duration
    expect(parts(0, clip({ loop: true, offset: 500 }), 1500)).toEqual([
      [1000, 500, 1000],
      [2000, 500, 1000],
      [3000, 500, 1000],
    ])
    expect(parts(2500, clip({ loop: true }), 1200)).toEqual([
      [0, 300, 900],
      [900, 0, 600],
    ])
  })

  it('a clip has its volume and linear fades', () => {
    const c = clip({ volume: 0.5, fadeIn: 1000, fadeOut: 500 })
    expect(clipGain(c, 0)).toBe(0)
    expect(clipGain(c, 500)).toBeCloseTo(0.25)
    expect(clipGain(c, 2000)).toBe(0.5)
    expect(clipGain(c, 2750)).toBeCloseTo(0.25)
    expect(clipGain(c, 2900)).toBeCloseTo(0.1)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('the time spent decoding counts: clips start where the playhead has got to', async () => {
    const starts: number[][] = []
    const param = { setValueAtTime() {}, linearRampToValueAtTime() {} }
    class FakeContext {
      currentTime = 10
      state = 'running'
      destination = {}
      createBuffer = () => ({ copyToChannel() {} })
      createGain = () => ({ gain: param, connect: (n: unknown) => n, disconnect() {} })
      createBufferSource = () => ({
        connect: (n: unknown) => n,
        disconnect() {},
        stop() {},
        start: (...a: number[]) => starts.push(a),
      })
      close = async () => {}
    }
    vi.stubGlobal('AudioContext', FakeContext)
    // decoding the built-in sound takes 300 ms of the video's clock
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const audio = previewAudio()
    const done = audio.start([clip({ src: 'pop' })], 0)
    now = 300
    await done
    // the clip starts at 1 s on the video's clock: 700 ms after the moment it is scheduled
    expect(starts).toHaveLength(1)
    expect(starts[0]![0]).toBeCloseTo(10.7)
    expect(starts[0]![1]).toBe(0)
    audio.close()
  })
})
