// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { readIff } from '../src/iff'
import { Iw44Decoder } from '../src/iw44'
import { compare, fixture, reference } from './helpers'

function decode(name: string) {
  const bytes = fixture(name)
  const dec = new Iw44Decoder()
  for (const c of readIff(bytes).children!)
    if (c.id === 'BG44') dec.decodeChunk(bytes, c.start, c.end)
  return dec
}

describe('IW44', () => {
  it('an IW44 picture decodes within one level of the reference per channel', () => {
    // Measured: every pixel of both fixtures matches DjVuLibre's output exactly.
    const grey = compare(decode('grey.djvu').render(), reference('grey.pgm.bzz'))
    expect(grey.max).toBeLessThanOrEqual(1)
    expect(grey.within1).toBe(1)
    const colour = compare(decode('colour.djvu').render(), reference('colour.ppm.bzz'))
    expect(colour.max).toBeLessThanOrEqual(1)
    expect(colour.within1).toBe(1)
  })

  it('an IW44 picture whose size is not a multiple of 32 matches the reference up to its edges', () => {
    // Detail runs into the partial blocks on the right and at the top (rows count from the
    // bottom); the whole picture, edges included, must match DjVuLibre's output to the level.
    for (const name of [
      'edge-33x33g.pgm',
      'edge-47x61g.pgm',
      'edge-100x70g.pgm',
      'edge-47x61c.ppm',
      'edge-181x40c.ppm',
    ]) {
      const result = compare(
        decode(name.replace(/\.p.m$/, '.djvu')).render(),
        reference(`${name}.bzz`),
      )
      expect({ name, max: result.max, mean: result.mean }).toEqual({ name, max: 0, mean: 0 })
    }
  })

  it('an IW44 picture with half-resolution chroma matches the reference', () => {
    // c44 -crcbhalf: the top bit of the header's delay byte is clear.
    const result = compare(decode('half-47x61c.djvu').render(), reference('half-47x61c.ppm.bzz'))
    expect([result.max, result.mean]).toEqual([0, 0])
  })

  it('reads the progressive chunks in order and refuses them out of order', () => {
    const bytes = fixture('grey.djvu')
    const chunks = readIff(bytes).children!.filter((c) => c.id === 'BG44')
    expect(chunks.length).toBe(3)
    const dec = new Iw44Decoder()
    expect(() => dec.decodeChunk(bytes, chunks[1]!.start, chunks[1]!.end)).toThrow()
    const first = new Iw44Decoder()
    first.decodeChunk(bytes, chunks[0]!.start, chunks[0]!.end)
    expect([first.width, first.height, first.grey]).toEqual([64, 48, true])
    // A reduced reconstruction stops the transform early: a quarter of the pixels.
    expect(first.render(2).width).toBe(32)
  })
})
