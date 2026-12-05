// SPDX-License-Identifier: Apache-2.0
// A hummed take as mono samples (docs/spec/music/hum.md, Agent and command line).
import { describe, expect, it, vi } from 'vitest'
import { readHumAudio } from '../src/hum-audio'
import * as wav from '../src/wav'

describe('hum audio', () => {
  it('readHumAudio refuses a WAV longer than the limit from its header', () => {
    const rate = 8000
    const long = wav.writeWav([new Float32Array(rate * 11)], rate)
    expect(() => readHumAudio(long, 'take.wav', { maxSeconds: 10 })).toThrow(
      /^take\.wav is longer than .* minutes/,
    )
    // the header is heard before the samples are held
    const header = vi.fn((h: wav.WavHeader) => {
      throw new RangeError(`${h.frames}`)
    })
    expect(() => wav.readWav(long, header)).toThrow(String(rate * 11))
    // a stereo take is mixed into one channel of the same length
    const left = new Float32Array(rate).fill(0.5)
    const right = new Float32Array(rate).fill(-0.25)
    const { samples, sampleRate } = readHumAudio(wav.writeWav([left, right], rate), 't.wav', {
      maxSeconds: 10,
    })
    expect(sampleRate).toBe(rate)
    expect(samples).toHaveLength(rate)
    expect(samples[100]).toBeCloseTo(0.125, 3)
    expect(() => readHumAudio(new Uint8Array(16), 'x.mp3', {})).toThrow('x.mp3 is not a WAV')
  })
})
