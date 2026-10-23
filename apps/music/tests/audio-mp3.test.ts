// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { encodeMp3 } from '../src/mp3-encode'

afterEach(() => vi.unstubAllGlobals())
it('music mp3 encodes stereo audio into decodable CBR frames', async () => {
  const binary = readFileSync(new URL('../src/glint.wasm', import.meta.url))
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(binary)),
  )
  const left = Float32Array.from(
    { length: 44100 },
    (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / 44100),
  )
  const right = Float32Array.from(
    { length: 44100 },
    (_, i) => 0.3 * Math.sin((2 * Math.PI * 660 * i) / 44100),
  )
  const bytes = await encodeMp3({ left, right, sampleRate: 44100 })
  let at = 0,
    frames = 0,
    priorMainBytes = 0
  // MPEG-1 Layer III headers, side information and reservoir references, ISO 11172-3.
  while (at + 4 < bytes.length) {
    expect(bytes[at]).toBe(0xff)
    expect(bytes[at + 1]! & 0xfe).toBe(0xfa)
    expect(bytes[at + 2]! >>> 4).toBe(11) // 192 kbit/s
    expect(bytes[at + 2]! & 0x0c).toBe(0) // 44.1 kHz
    expect(bytes[at + 3]! >>> 6).toBeLessThan(3) // stereo
    const length = Math.floor((144000 * 192) / 44100) + ((bytes[at + 2]! >> 1) & 1)
    const side = at + 4
    const reservoir = (bytes[side]! << 1) | (bytes[side + 1]! >> 7)
    expect(reservoir).toBeLessThanOrEqual(Math.min(511, priorMainBytes))
    // part2_3_length from all four granule/channel side-information records.
    let bits = 0
    for (let record = 0; record < 4; record++) {
      const start = 20 + record * 59
      let size = 0
      for (let bit = 0; bit < 12; bit++) {
        const p = start + bit
        size = (size << 1) | ((bytes[side + (p >> 3)]! >> (7 - (p & 7))) & 1)
      }
      bits += size
    }
    expect(bits).toBeLessThanOrEqual((length - 36 + reservoir) * 8)
    priorMainBytes += length - 36
    at += length
    frames++
  }
  expect(at).toBe(bytes.length)
  expect(frames * 1152).toBeGreaterThanOrEqual(44100)
  expect(frames * 1152).toBeLessThan(44100 + 4000)
})
