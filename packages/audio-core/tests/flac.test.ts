// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { encodeFlacFile, quantize } from '../src/flac'
import { decodeFlac, readFlac, streamInfo } from '../src/flac-decode'
import { noise, sine } from './helpers'

const RATE = 44100

function pcmBytes(channels: Int32Array[], bits: number): Uint8Array {
  const bytes = bits / 8
  const out = new Uint8Array(channels[0]!.length * channels.length * bytes)
  let at = 0
  for (let i = 0; i < channels[0]!.length; i++)
    for (const c of channels) for (let b = 0; b < bytes; b++) out[at++] = (c[i]! >> (8 * b)) & 0xff
  return out
}

describe('flac', () => {
  it('the FLAC stream has a valid STREAMINFO and frame CRCs', () => {
    const left = sine(440, 1, RATE, 0.4)
    const right = noise(left.length, 0.2)
    const file = encodeFlacFile([left, right], RATE, 16)
    const info = streamInfo(file)
    expect(info).toMatchObject({ sampleRate: RATE, channels: 2, bits: 16, total: left.length })
    expect(info.maxBlock).toBeGreaterThanOrEqual(info.minBlock)
    expect(info.maxFrame).toBeGreaterThan(0)
    const md5 = createHash('md5')
      .update(pcmBytes(quantize([left, right], 16), 16))
      .digest()
    expect([...info.md5]).toEqual([...md5])
    // decodeFlac checks every header CRC-8 and frame CRC-16
    expect(decodeFlac(file).frames).toBe(Math.ceil(left.length / info.maxBlock))
    // smaller than the PCM
    expect(file.length).toBeLessThan(left.length * 4)
  })

  it('a FLAC that states no length is read to its end, and a cut one throws', () => {
    const left = sine(330, 0.5, RATE, 0.4)
    const file = encodeFlacFile([left], RATE, 16)
    // a live encoder's STREAMINFO: total samples (36 bits from byte 21's low nibble) unknown
    const streamed = file.slice()
    streamed[21] = streamed[21]! & 0xf0
    streamed.fill(0, 22, 26)
    const { channels, info } = decodeFlac(streamed)
    expect(info.total).toBe(left.length)
    expect(channels[0]).toEqual(quantize([left], 16)[0])
    // cut inside the metadata, and inside a frame: an error, never a hang
    expect(() => decodeFlac(file.slice(0, 30))).toThrow()
    expect(() => decodeFlac(file.slice(0, file.length - 10))).toThrow()
    // the same cuts of the stream with no length: never a shorter recording
    expect(() => decodeFlac(streamed.slice(0, 30))).toThrow()
    expect(() => decodeFlac(streamed.slice(0, 40))).toThrow(/metadata/)
    expect(() => decodeFlac(streamed.slice(0, streamed.length - 1))).toThrow()
    expect(() => decodeFlac(streamed.slice(0, streamed.length - 10))).toThrow()
  })

  it('a FLAC with no length ending one byte into a frame throws', () => {
    // one whole frame (under one block), then only the first byte of the next
    const file = encodeFlacFile([sine(330, 0.02, RATE, 0.4)], RATE, 16)
    const streamed = file.slice()
    streamed[21] = streamed[21]! & 0xf0
    streamed.fill(0, 22, 26)
    expect(decodeFlac(streamed).frames).toBe(1)
    for (const tail of [[0xff], [0xff, 0xf8]]) {
      const cut = new Uint8Array(streamed.length + tail.length)
      cut.set(streamed)
      cut.set(tail, streamed.length)
      expect(() => decodeFlac(cut)).toThrow()
    }
  })

  it('a FLAC whose STREAMINFO states fewer samples than its frames hold throws', () => {
    const file = encodeFlacFile([sine(330, 3, RATE, 0.4)], RATE, 16)
    // total samples: 36 bits from byte 21's low nibble; one second of the three
    const short = file.slice()
    short[21] = short[21]! & 0xf0
    short.set([0, 0, RATE >> 8, RATE & 0xff], 22)
    expect(streamInfo(short).total).toBe(RATE)
    expect(() => decodeFlac(short, { maxSeconds: 2 })).toThrow(/STREAMINFO/)
  })

  it('a FLAC ending in an ID3v1 tag or zero padding is read, and other trailing bytes throw', () => {
    const left = sine(330, 0.3, RATE, 0.4)
    const file = encodeFlacFile([left], RATE, 16)
    const expected = quantize([left], 16)[0]
    const withTail = (...tails: number[][]) => {
      const out = new Uint8Array(file.length + tails.reduce((n, t) => n + t.length, 0))
      out.set(file)
      let at = file.length
      for (const t of tails) {
        out.set(t, at)
        at += t.length
      }
      return out
    }
    const tag = new Array<number>(128).fill(0x20)
    tag.splice(0, 3, 0x54, 0x41, 0x47) // "TAG"
    const zeros = new Array<number>(300).fill(0)
    for (const tails of [[tag], [zeros], [zeros, tag]]) {
      const { channels, info } = decodeFlac(withTail(...tails))
      expect(info.total).toBe(left.length)
      expect(channels[0]).toEqual(expected)
    }
    // anything else after the frames is no FLAC this decoder trusts
    expect(() => decodeFlac(withTail([1, 2, 3]))).toThrow()
    expect(() => decodeFlac(withTail(tag, [1]))).toThrow()
    expect(() => decodeFlac(withTail(tag.slice(0, 100)))).toThrow()
  })

  it('a FLAC whose STREAMINFO states less than its last frame holds throws', () => {
    // two whole frames, the stated length ending inside the second: no frame after it
    const block = streamInfo(encodeFlacFile([sine(330, 0.2, RATE, 0.4)], RATE, 16)).maxBlock
    const file = encodeFlacFile([sine(330, (2 * block) / RATE, RATE, 0.4)], RATE, 16)
    expect(decodeFlac(file).frames).toBe(2)
    const stated = block + block / 2
    const short = file.slice()
    short[21] = short[21]! & 0xf0
    short.set([0, (stated >> 16) & 0xff, (stated >> 8) & 0xff, stated & 0xff], 22)
    expect(streamInfo(short).total).toBe(stated)
    expect(() => decodeFlac(short)).toThrow(/STREAMINFO/)
  })

  it('a FLAC whose frames have more channels than STREAMINFO states throws', () => {
    const file = encodeFlacFile([sine(330, 0.2, RATE, 0.4), sine(440, 0.2, RATE, 0.4)], RATE, 16)
    // channels − 1: three bits at byte 20, after the 20-bit sample rate
    const mono = file.slice()
    mono[20] = mono[20]! & ~0x0e
    expect(streamInfo(mono).channels).toBe(1)
    expect(() => decodeFlac(mono)).toThrow(/channels/)
    expect(() => readFlac(mono, { mono: true })).toThrow(/channels/)
  })

  it('a FLAC with more samples than the limit is refused, every channel counted', () => {
    const eight = Array.from({ length: 8 }, () => new Float32Array(RATE))
    const file = encodeFlacFile(eight, RATE, 16)
    expect(() => decodeFlac(file, { maxSeconds: 180, maxSamples: RATE * 4 })).toThrow(
      /more than 176400 samples \(8 channels/,
    )
    const streamed = file.slice()
    streamed[21] = streamed[21]! & 0xf0
    streamed.fill(0, 22, 26)
    expect(() => readFlac(streamed, { maxSamples: RATE * 4, mono: true })).toThrow(/samples/)
    expect(decodeFlac(file, { maxSamples: RATE * 8 }).info.total).toBe(RATE)
  })

  it('a FLAC read as mono is its channels mixed block by block', () => {
    const left = sine(220, 0.5, RATE, 0.4)
    const right = noise(left.length, 0.2)
    const file = encodeFlacFile([left, right], RATE, 24)
    const both = readFlac(file).channels
    const [mono] = readFlac(file, { mono: true }).channels
    expect(mono).toHaveLength(left.length)
    for (const i of [0, 1, 500, 4096, left.length - 1])
      expect(mono![i]).toBeCloseTo((both[0]![i]! + both[1]![i]!) / 2, 6)
  })

  it('a FLAC longer than the limit is refused before its samples are held', () => {
    const file = encodeFlacFile([new Float32Array(RATE * 3)], RATE, 16)
    expect(() => decodeFlac(file, { maxSeconds: 2 })).toThrow(/longer than 2 s/)
    const streamed = file.slice()
    streamed[21] = streamed[21]! & 0xf0
    streamed.fill(0, 22, 26)
    expect(() => decodeFlac(streamed, { maxSeconds: 2 })).toThrow(/longer than 2 s/)
    expect(decodeFlac(file, { maxSeconds: 3 }).info.total).toBe(RATE * 3)
  })

  it('a FLAC decodes to the same samples', () => {
    for (const bits of [16, 24] as const)
      for (const count of [1, 2, 3]) {
        const channels = Array.from({ length: count }, (_, c) => {
          const x = sine(220 * (c + 1), 0.3, RATE, 0.3)
          const n = noise(x.length, 0.05, c + 3)
          return x.map((v, i) => v + n[i]!)
        })
        // silence and the extremes
        channels[0]!.fill(0, 100, 5000)
        channels[0]![6000] = 1
        channels[0]![6001] = -1
        const expected = quantize(channels, bits)
        const { channels: back, info } = decodeFlac(encodeFlacFile(channels, RATE, bits))
        expect(info.bits).toBe(bits)
        expect(back).toHaveLength(count)
        back.forEach((c, i) => expect(c).toEqual(expected[i]))
      }
  })
})
