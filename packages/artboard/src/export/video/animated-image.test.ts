// SPDX-License-Identifier: Apache-2.0
// APNG and animated WebP (docs/spec/editors.md, Video and animated GIF export): written
// from the browser's own PNG and WebP encoding of each frame. The tests feed still images
// made here and read the result back chunk by chunk.
import { deflateSync, crc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { AnimatedImageTooLargeError, animatedImageWriter } from './animated-image'

const u32 = (b: Uint8Array, at: number) =>
  ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0
const le24 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)
const le32 = (b: Uint8Array, at: number) => (le24(b, at) | (b[at + 3]! << 24)) >>> 0
const ascii = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n))

/** a w × h RGBA PNG of one colour, as a browser's encoder writes one */
function png(w: number, h: number, r: number): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(w, 0)
  header.writeUInt32BE(h, 4)
  header.set([8, 6, 0, 0, 0], 8)
  const row = Buffer.from([0, ...Array.from({ length: w }, () => [r, 40, 200, 255]).flat()])
  const raw = Buffer.concat(Array.from({ length: h }, () => row))
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}

/** a still WebP as a browser writes one: VP8L, or VP8X with ALPH and VP8 (payloads made up) */
function webp(r: number, alpha = false): Uint8Array {
  const chunk = (type: string, data: number[]) => {
    const pad = data.length % 2 ? [0] : []
    const size = data.length
    return [...Buffer.from(type), size & 255, (size >> 8) & 255, 0, 0, ...data, ...pad]
  }
  const body = alpha
    ? [
        ...chunk('VP8X', [0x10, 0, 0, 0, 3, 0, 0, 3, 0, 0]),
        ...chunk('ALPH', [r, 1, 2]),
        ...chunk('VP8 ', [r, 9, 9, 9]),
      ]
    : chunk('VP8L', [0x2f, r, 7, 7, 7])
  const size = body.length + 4
  return new Uint8Array([
    ...Buffer.from('RIFF'),
    size & 255,
    (size >> 8) & 255,
    0,
    0,
    ...Buffer.from('WEBP'),
    ...body,
  ])
}

/** an APNG's chunks: the size, the loop count, each frame's delay and data chunk types */
function readApng(b: Uint8Array) {
  expect([...b.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const chunks: { type: string; data: Uint8Array }[] = []
  for (let at = 8; at < b.length;) {
    const n = u32(b, at)
    const type = ascii(b, at + 4)
    const data = b.subarray(at + 8, at + 8 + n)
    // every chunk's CRC is right
    expect(u32(b, at + 8 + n), type).toBe(crc32(b.subarray(at + 4, at + 8 + n)))
    chunks.push({ type, data })
    at += 12 + n
  }
  const types = chunks.map((c) => c.type)
  const ihdr = chunks.find((c) => c.type === 'IHDR')!.data
  const actl = chunks.find((c) => c.type === 'acTL')!.data
  const fctl = chunks.filter((c) => c.type === 'fcTL').map((c) => c.data)
  const seq = chunks
    .filter((c) => c.type === 'fcTL' || c.type === 'fdAT')
    .map((c) => u32(c.data, 0))
  return {
    types,
    width: u32(ihdr, 0),
    height: u32(ihdr, 4),
    frames: u32(actl, 0),
    plays: u32(actl, 4),
    delays: fctl.map((f) => [(f[20]! << 8) | f[21]!, (f[22]! << 8) | f[23]!]),
    sizes: fctl.map((f) => [u32(f, 4), u32(f, 8)]),
    seq,
  }
}

/** an animated WebP's chunks: the canvas, the flags, the loop count and each frame */
function readWebp(b: Uint8Array) {
  expect(ascii(b, 0)).toBe('RIFF')
  expect(le32(b, 4)).toBe(b.length - 8)
  expect(ascii(b, 8)).toBe('WEBP')
  const chunks: { type: string; data: Uint8Array }[] = []
  for (let at = 12; at < b.length;) {
    const n = le32(b, at + 4)
    chunks.push({ type: ascii(b, at), data: b.subarray(at + 8, at + 8 + n) })
    at += 8 + n + (n % 2)
  }
  const vp8x = chunks[0]!
  expect(vp8x.type).toBe('VP8X')
  const anim = chunks.find((c) => c.type === 'ANIM')!.data
  const frames = chunks.filter((c) => c.type === 'ANMF').map((c) => c.data)
  return {
    types: chunks.map((c) => c.type),
    flags: vp8x.data[0]!,
    width: le24(vp8x.data, 4) + 1,
    height: le24(vp8x.data, 7) + 1,
    loops: anim[4]! | (anim[5]! << 8),
    durations: frames.map((f) => le24(f, 12)),
    sizes: frames.map((f) => [le24(f, 6) + 1, le24(f, 9) + 1]),
    blend: frames.map((f) => f[15]!),
    inner: frames.map((f) => ascii(f, 16)),
  }
}

describe('animated images', () => {
  it('an APNG has a frame per change with its delay, loops and keeps the size', () => {
    const apng = animatedImageWriter('apng', 4, 3, 15)
    for (const r of [0, 0, 0, 128, 255, 255]) apng.add(png(4, 3, r))
    const got = readApng(apng.finish())
    expect([got.width, got.height]).toEqual([4, 3])
    expect(got.frames).toBe(3)
    expect(got.plays).toBe(0)
    // the three still frames are one of 3/15 s, then 1/15 s and 2/15 s, in whole ms
    expect(got.delays).toEqual([
      [200, 1000],
      [67, 1000],
      [133, 1000],
    ])
    expect(got.sizes).toEqual([
      [4, 3],
      [4, 3],
      [4, 3],
    ])
    // the first frame is the default image (IDAT); the others are fdAT, numbered in order
    expect(got.types).toEqual([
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
    expect(got.seq).toEqual([0, 1, 2, 3, 4])
  })

  it('an animated WebP has a frame per change with its duration, loops and keeps the size', () => {
    const anim = animatedImageWriter('webp', 4, 3, 15)
    for (const r of [0, 0, 0, 128, 255, 255]) anim.add(webp(r))
    const got = readWebp(anim.finish())
    expect(got.types).toEqual(['VP8X', 'ANIM', 'ANMF', 'ANMF', 'ANMF'])
    expect([got.width, got.height]).toEqual([4, 3])
    // animation (0x02); the frames are VP8L, which may carry alpha (0x10)
    expect(got.flags & 0x02).toBe(0x02)
    expect(got.loops).toBe(0)
    // ms, rounded so that they add up to the length: 200, 67, 133 = 400 ms for 6 frames
    expect(got.durations).toEqual([200, 67, 133])
    expect(got.sizes).toEqual([
      [4, 3],
      [4, 3],
      [4, 3],
    ])
    // each frame replaces the one before (no blending)
    expect(got.blend).toEqual([2, 2, 2])
    expect(got.inner).toEqual(['VP8L', 'VP8L', 'VP8L'])
    // a frame with alpha keeps its ALPH and VP8 chunks; the file says it has alpha
    const alpha = animatedImageWriter('webp', 4, 3, 10)
    alpha.add(webp(1, true))
    const one = readWebp(alpha.finish())
    expect(one.inner).toEqual(['ALPH'])
    expect(one.flags & 0x10).toBe(0x10)
    expect(one.durations).toEqual([100])
  })

  it('an animated picture stops past its frame budget, counting each distinct frame once', () => {
    const budget = png(4, 3, 0).length + png(4, 3, 128).length
    const apng = animatedImageWriter('apng', 4, 3, 10, true, budget)
    // repeats of a frame cost nothing
    for (const r of [0, 0, 0, 0, 128]) apng.add(png(4, 3, r))
    expect(() => apng.add(png(4, 3, 255))).toThrow(AnimatedImageTooLargeError)
  })

  it('above 50 fps frames hold for at least 20 ms, so browsers play them at their speed', () => {
    const apng = animatedImageWriter('apng', 4, 3, 120)
    // 13 distinct frames at 120 fps: 108 ms in all
    for (let r = 0; r < 13; r++) apng.add(png(4, 3, r * 10))
    const got = readApng(apng.finish())
    const delays = got.delays.map(([ms]) => ms!)
    expect(delays.every((ms) => ms >= 20)).toBe(true)
    expect(delays.reduce((sum, ms) => sum + ms, 0)).toBe(108)
    const anim = animatedImageWriter('webp', 4, 3, 100)
    for (let r = 0; r < 10; r++) anim.add(webp(r))
    const durations = readWebp(anim.finish()).durations
    expect(durations.every((ms) => ms >= 20)).toBe(true)
    expect(durations.reduce((sum, ms) => sum + ms, 0)).toBe(100)
    // 50 fps and below are untouched
    const fifty = animatedImageWriter('webp', 4, 3, 50)
    for (let r = 0; r < 3; r++) fifty.add(webp(r))
    expect(readWebp(fifty.finish()).durations).toEqual([20, 20, 20])
  })

  it('an APNG or animated WebP asked to play once says so', () => {
    const apng = animatedImageWriter('apng', 4, 3, 10, false)
    for (const r of [0, 128]) apng.add(png(4, 3, r))
    expect(readApng(apng.finish())).toMatchObject({ frames: 2, plays: 1 })
    const anim = animatedImageWriter('webp', 4, 3, 10, false)
    for (const r of [0, 128]) anim.add(webp(r))
    expect(readWebp(anim.finish()).loops).toBe(1)
  })
})
