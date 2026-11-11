// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { encodeFlacFile } from '../src/flac'
import { peaks } from '../src/peaks'
import { remap, resample } from '../src/resample'
import { sniffRate } from '../src/sniff'
import { writeWav } from '../src/wav'
import { frequency, sine } from './helpers'

describe('peaks, resampling and the header sniffer', () => {
  it('peaks give each column its lowest and highest sample', () => {
    const x = new Float32Array(100_000)
    x[10] = -0.5
    x[60_000] = 0.75
    const p = peaks([{ source: [x], offset: 0, length: x.length, at: 1000 }], 0, 101_000, 10)
    expect(p[0]).toBe(-0.5)
    expect(p[13]).toBe(0.75)
    expect(p[4]).toBe(0)
  })

  it('resampling keeps the frequency and remap mixes down', () => {
    const [y] = resample([sine(1000, 1, 44100)], 44100, 48000)
    expect(y!.length).toBe(48000)
    expect(frequency(y!, 48000, 1000, 47000)).toBeCloseTo(1000, 0)
    const [mono] = remap([Float32Array.of(1, 0), Float32Array.of(0, 1)], 1)
    expect([...mono!]).toEqual([0.5, 0.5])
    expect(remap([Float32Array.of(1)], 2)).toHaveLength(2)
  })

  it('the sniffer reads the rate of WAV, FLAC and MP3 headers', () => {
    const one = [new Float32Array(100)]
    expect(sniffRate(writeWav(one, 22050))).toBe(22050)
    expect(sniffRate(encodeFlacFile(one, 44100))).toBe(44100)
    const mp3 = new Uint8Array(64)
    mp3.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 2], 0)
    mp3.set([0xff, 0xfb, 0x94, 0x64], 12) // MPEG 1 layer III, 48 kHz
    expect(sniffRate(mp3)).toBe(48000)
    expect(sniffRate(new Uint8Array(64))).toBeUndefined()
  })
})
