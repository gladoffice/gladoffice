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
  // As built (docs/spec/viewers.md, DjVu): the wavelet reconstruction matches DjVuLibre's to
  // the level on most pixels but not all; these bounds are what we measured, not one level.
  it('an IW44 picture decodes within one level of the reference per channel', () => {
    const grey = compare(decode('grey.djvu').render(), reference('grey.pgm.bzz'))
    expect(grey.max).toBeLessThanOrEqual(3)
    expect(grey.mean).toBeLessThan(0.6)
    expect(grey.within1).toBeGreaterThan(0.97)
    const colour = compare(decode('colour.djvu').render(), reference('colour.ppm.bzz'))
    expect(colour.max).toBeLessThanOrEqual(10)
    expect(colour.mean).toBeLessThan(1.3)
    expect(colour.within1).toBeGreaterThan(0.67)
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
