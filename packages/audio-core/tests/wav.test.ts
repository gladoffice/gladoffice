// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { isWav, readWav, readWavSteps, writeWav } from '../src/wav'

it('a long WAV is read a step at a time', () => {
  const wav = writeWav([new Float32Array(48000 * 60).fill(0.5)], 48000)
  expect([...readWavSteps(wav)].length).toBeGreaterThan(100)
  expect(readWav(wav).channels[0]!.every((sample) => sample === 0.5)).toBe(true)
})

function header(
  format: number,
  channels: number,
  rate: number,
  bits: number,
  data: Uint8Array,
  extensible?: number,
): Uint8Array {
  const fmtSize = extensible ? 40 : 16
  const out = new Uint8Array(12 + 8 + fmtSize + 8 + data.length)
  const view = new DataView(out.buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => (out[at + i] = c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, out.length - 8, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, fmtSize, true)
  view.setUint16(20, extensible ? 0xfffe : format, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, (rate * channels * bits) / 8, true)
  view.setUint16(32, (channels * bits) / 8, true)
  view.setUint16(34, bits, true)
  if (extensible) {
    view.setUint16(36, 22, true)
    view.setUint16(38, bits, true)
    view.setUint32(40, 3, true)
    view.setUint16(44, extensible, true) // the sub-format GUID starts with the format tag
  }
  text(20 + fmtSize, 'data')
  view.setUint32(24 + fmtSize, data.length, true)
  out.set(data, 28 + fmtSize)
  return out
}

describe('wav', () => {
  it('a 16-bit and a 24-bit WAV read back sample for sample', () => {
    for (const bits of [16, 24] as const) {
      const max = 2 ** (bits - 1)
      const left = Float32Array.from(
        { length: 1000 },
        (_, i) => Math.round(((i * 37) % 2000) - 1000) / max,
      )
      const right = Float32Array.from(left, (v) => -v)
      left[0] = (max - 1) / max
      right[0] = -1
      const wav = writeWav([left, right], 44100, bits)
      const back = readWav(wav)
      expect(back.sampleRate).toBe(44100)
      expect(back.bits).toBe(bits)
      expect(back.channels).toHaveLength(2)
      for (let i = 0; i < left.length; i++) {
        expect(Math.round(back.channels[0]![i]! * max)).toBe(Math.round(left[i]! * max))
        expect(Math.round(back.channels[1]![i]! * max)).toBe(Math.round(right[i]! * max))
      }
      // writing what was read gives the same bytes
      expect(writeWav(back.channels, back.sampleRate, bits)).toEqual(wav)
    }
  })

  it('a float and an extensible WAV open', () => {
    const values = [0, 0.25, -0.5, 0.999, -1]
    const float = new Uint8Array(values.length * 4)
    values.forEach((v, i) => new DataView(float.buffer).setFloat32(i * 4, v, true))
    const a = readWav(header(3, 1, 48000, 32, float))
    expect(a.sampleRate).toBe(48000)
    expect([...a.channels[0]!]).toEqual(values.map((v) => Math.fround(v)))

    const b = readWav(header(0, 1, 22050, 32, float, 3))
    expect([...b.channels[0]!]).toEqual(values.map((v) => Math.fround(v)))

    const pcm = new Uint8Array(4)
    new DataView(pcm.buffer).setInt16(0, 16384, true)
    new DataView(pcm.buffer).setInt16(2, -32768, true)
    const c = readWav(header(0, 2, 8000, 16, pcm, 1))
    expect(c.channels.map((ch) => ch[0])).toEqual([0.5, -1])
    expect(() => readWav(new Uint8Array(20))).toThrow()
  })

  it('a WAV whose recorder never closed it opens with the sound that is there', () => {
    const wav = writeWav([Float32Array.of(0.25, -0.5, 0.75)], 48000)
    const view = new DataView(wav.buffer)
    view.setUint32(40, 0, true)
    // a file that says it is whole has no sound: what follows is another chunk
    expect(readWav(wav).channels[0]).toHaveLength(0)
    // the sizes a recorder writes first and corrects at the end: none, or an empty file's
    for (const riff of [0, 36]) {
      view.setUint32(4, riff, true)
      expect([...readWav(wav).channels[0]!]).toEqual([0.25, -0.5, 0.75])
    }
  })

  it('an RF64 WAV opens, its sizes taken from the bytes there are', () => {
    // RF64 (and BW64): the RIFF sizes are 0xFFFFFFFF, the real ones sit in a ds64 chunk
    const pcm = new Uint8Array(8)
    ;[1000, -2000, 16384, -32768].forEach((v, i) =>
      new DataView(pcm.buffer).setInt16(i * 2, v, true),
    )
    const riff = header(1, 2, 44100, 16, pcm)
    const ds64 = new Uint8Array(8 + 28)
    ds64.set([...'ds64'].map((c) => c.charCodeAt(0)))
    new DataView(ds64.buffer).setUint32(4, 28, true)
    for (const id of ['RF64', 'BW64']) {
      const rf64 = new Uint8Array(riff.length + ds64.length)
      rf64.set(riff.subarray(0, 12))
      rf64.set(ds64, 12)
      rf64.set(riff.subarray(12), 12 + ds64.length)
      rf64.set([...id].map((c) => c.charCodeAt(0)))
      const view = new DataView(rf64.buffer)
      view.setUint32(4, 0xffffffff, true)
      view.setUint32(rf64.length - pcm.length - 4, 0xffffffff, true)
      expect(isWav(rf64), id).toBe(true)
      const back = readWav(rf64)
      expect(back.sampleRate).toBe(44100)
      expect(back.channels.map((c) => [...c])).toEqual([
        [1000 / 32768, 16384 / 32768],
        [-2000 / 32768, -1],
      ])
    }
  })
})
