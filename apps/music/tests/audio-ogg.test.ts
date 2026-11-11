// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { oggCrc, muxOpus } from '@gladoffice/audio-core/encoders/ogg-mux'
import { resampleStereo } from '@gladoffice/audio-core/encoders/resample-stereo'

function pages(bytes: Uint8Array) {
  const result: Uint8Array[] = []
  for (let at = 0; at < bytes.length;) {
    const laces = bytes.subarray(at + 27, at + 27 + bytes[at + 26]!)
    const size = 27 + laces.length + laces.reduce((a, b) => a + b, 0)
    result.push(bytes.slice(at, at + size))
    at += size
  }
  return result
}

describe('Ogg Opus', () => {
  it('music ogg writes CRC, packet lacing, continued pages and EOS granules', () => {
    expect(oggCrc(new TextEncoder().encode('123456789'))).toBe(0x89a1897f)
    const packets = [
      new Uint8Array(255).fill(1),
      new Uint8Array(65025).fill(2),
      new Uint8Array(512).fill(3),
    ]
    const output = pages(
      muxOpus(
        packets.map((data) => ({ data, samples: 960 })),
        312,
        2500,
      ),
    )
    expect(output.length).toBe(6)
    output.forEach((page, i) => {
      expect(new TextDecoder().decode(page.subarray(0, 4))).toBe('OggS')
      const view = new DataView(page.buffer)
      expect(view.getUint32(18, true)).toBe(i)
      const crc = view.getUint32(22, true)
      view.setUint32(22, 0, true)
      expect(oggCrc(page)).toBe(crc)
    })
    expect(output[0]![5]).toBe(2)
    expect(new TextDecoder().decode(output[0]!.subarray(28, 36))).toBe('OpusHead')
    expect(new DataView(output[0]!.buffer).getUint16(38, true)).toBe(312)
    expect([...output[2]!.subarray(27, 29)]).toEqual([255, 0])
    expect(new DataView(output[3]!.buffer).getBigUint64(6, true)).toBe(0xffffffffffffffffn)
    expect(output[4]![5]).toBe(1)
    expect(output.at(-1)![5]! & 4).toBe(4)
    expect(new DataView(output.at(-1)!.buffer).getBigUint64(6, true)).toBe(2812n)
  })

  it('music opus resampling preserves stereo pitch and rejects images', () => {
    const rate = 44100
    const left = Float32Array.from({ length: rate / 10 }, (_, i) =>
      Math.sin((2 * Math.PI * 1000 * i) / rate),
    )
    const right = left.map((x) => -x)
    const out = resampleStereo({ left, right, sampleRate: rate }, 48000)
    expect(out.left.length).toBe(4800)
    let error = 0,
      image = 0
    for (let i = 64; i < 4700; i++) {
      error += (out.left[i]! - Math.sin((2 * Math.PI * 1000 * i) / 48000)) ** 2
      image += out.left[i]! * Math.sin((2 * Math.PI * 4900 * i) / 48000)
      expect(out.right[i]).toBeCloseTo(-out.left[i]!, 6)
    }
    expect(Math.sqrt(error / 4636)).toBeLessThan(0.001)
    expect(Math.abs(image / 4636)).toBeLessThan(0.002)
  })
})
