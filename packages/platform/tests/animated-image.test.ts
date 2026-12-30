// SPDX-License-Identifier: Apache-2.0
// The shared APNG and animated WebP writer (docs/spec/image-editor.md, Animation → Formats
// out): the frames' own delays in ms and the plays count, read back chunk by chunk.
import { crc32 as nodeCrc32, deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { pngChunk, riffChunk, riffWebp, writeAnimatedWebp, writeApng } from '../src/animated-image'

const u32 = (b: Uint8Array, at: number) =>
  ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0
const le24 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)
const le32 = (b: Uint8Array, at: number) => (le24(b, at) | (b[at + 3]! << 24)) >>> 0
const ascii = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4))

/** a w × h RGBA PNG of one colour */
function png(w: number, h: number, r: number): Uint8Array {
  const header = [0, 0, 0, w, 0, 0, 0, h, 8, 6, 0, 0, 0]
  const row = [0, ...Array.from({ length: w }, () => [r, 40, 200, 255]).flat()]
  const raw = new Uint8Array(Array.from({ length: h }, () => row).flat())
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...pngChunk('IHDR', header),
    ...pngChunk('IDAT', new Uint8Array(deflateSync(raw))),
    ...pngChunk('IEND', []),
  ])
}

describe('the shared animated-image writer', () => {
  it("APNG chunks carry each frame's delay and the plays", () => {
    const out = writeApng(
      [
        { png: png(3, 2, 0), delay: 120 },
        { png: png(3, 2, 99), delay: 40 },
        { png: png(3, 2, 200), delay: 1500 },
      ],
      3,
    )
    const chunks: { type: string; data: Uint8Array }[] = []
    for (let at = 8; at < out.length;) {
      const n = u32(out, at)
      expect(u32(out, at + 8 + n)).toBe(nodeCrc32(out.subarray(at + 4, at + 8 + n)))
      chunks.push({ type: ascii(out, at + 4), data: out.subarray(at + 8, at + 8 + n) })
      at += 12 + n
    }
    expect(chunks.map((c) => c.type)).toEqual([
      'IHDR',
      'acTL',
      'fcTL',
      'IDAT',
      'fcTL',
      'fdAT',
      'fcTL',
      'fdAT',
      'IEND',
    ])
    const actl = chunks.find((c) => c.type === 'acTL')!.data
    expect([u32(actl, 0), u32(actl, 4)]).toEqual([3, 3])
    const delays = chunks
      .filter((c) => c.type === 'fcTL')
      .map((c) => [(c.data[20]! << 8) | c.data[21]!, (c.data[22]! << 8) | c.data[23]!])
    expect(delays).toEqual([
      [120, 1000],
      [40, 1000],
      [1500, 1000],
    ])
    // sequence numbers run through fcTL and fdAT in order
    expect(
      chunks.filter((c) => c.type === 'fcTL' || c.type === 'fdAT').map((c) => u32(c.data, 0)),
    ).toEqual([0, 1, 2, 3, 4])
    // forever is 0
    const forever = writeApng([{ png: png(1, 1, 0), delay: 100 }], 0)
    expect(u32(forever, 8 + 25 + 12)).toBe(0)
  })

  it('an APNG frame held past 65.5 s keeps its length in hundredths of a second', () => {
    const out = writeApng([{ png: png(1, 1, 0), delay: 90_000 }], 0)
    // signature, IHDR, acTL, then the fcTL's data: its delay at 20
    const fctl = 8 + 25 + 20 + 8
    expect(ascii(out, fctl - 4)).toBe('fcTL')
    expect([
      (out[fctl + 20]! << 8) | out[fctl + 21]!,
      (out[fctl + 22]! << 8) | out[fctl + 23]!,
    ]).toEqual([9000, 100])
  })

  it("animated WebP chunks carry each frame's duration and the loop count", () => {
    const still = (r: number) => riffWebp([riffChunk('VP8L', [0x2f, r, 7, 7, 7])])
    const out = writeAnimatedWebp(
      [
        { webp: still(1), delay: 70 },
        { webp: still(2), delay: 250 },
      ],
      5,
      4,
      2,
    )
    expect(ascii(out, 0)).toBe('RIFF')
    expect(le32(out, 4)).toBe(out.length - 8)
    expect(ascii(out, 8)).toBe('WEBP')
    const chunks: { type: string; data: Uint8Array }[] = []
    for (let at = 12; at < out.length;) {
      const n = le32(out, at + 4)
      chunks.push({ type: ascii(out, at), data: out.subarray(at + 8, at + 8 + n) })
      at += 8 + n + (n % 2)
    }
    expect(chunks.map((c) => c.type)).toEqual(['VP8X', 'ANIM', 'ANMF', 'ANMF'])
    const vp8x = chunks[0]!.data
    expect(vp8x[0]! & 0x02).toBe(0x02)
    expect([le24(vp8x, 4) + 1, le24(vp8x, 7) + 1]).toEqual([5, 4])
    const anim = chunks[1]!.data
    expect(anim[4]! | (anim[5]! << 8)).toBe(2)
    const frames = chunks.filter((c) => c.type === 'ANMF').map((c) => c.data)
    expect(frames.map((f) => le24(f, 12))).toEqual([70, 250])
    expect(frames.map((f) => ascii(f, 16))).toEqual(['VP8L', 'VP8L'])
  })
})
