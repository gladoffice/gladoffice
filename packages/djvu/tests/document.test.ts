// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { DjvuFormatError, DjvuIndirectError, DjvuPageError, openDjvu } from '../src/index'
import { readChunks, readIff } from '../src/iff'
import { compare, crop, fixture, reference } from './helpers'

describe('DjVu documents', () => {
  it('a compound page composes mask, foreground and background', () => {
    const doc = openDjvu(fixture('compound.djvu'))
    expect(doc.page(0)).toEqual({ width: 157, height: 93, dpi: 300, rotation: 0 })
    const full = compare(doc.render(0), reference('compound.ppm.bzz'))
    // The layers are IW44 at 1/3 and 1/12 of the page: their error (iw44.test.ts) carries over.
    expect(full.max).toBeLessThanOrEqual(12)
    expect(full.mean).toBeLessThan(1.8)
    // At half size; DjVuLibre leaves out the partial top row.
    const half = doc.render(0, 2)
    expect([half.width, half.height]).toEqual([79, 47])
    const reduced = compare(crop(half, 0, 1), reference('compound-2.ppm.bzz'))
    expect(reduced.mean).toBeLessThan(1.8)
    // Per-blit colours (FGbz) are exact.
    expect(
      compare(openDjvu(fixture('palette.djvu')).render(0), reference('palette.ppm.bzz')).max,
    ).toBe(0)
  })

  it('a bundled document lists its pages and reads each', () => {
    const doc = openDjvu(fixture('bundle.djvu'))
    expect(doc.pageCount).toBe(2)
    expect(doc.page(0)).toEqual({ width: 157, height: 93, dpi: 300, rotation: 0 })
    // Page 2 is turned a quarter counter-clockwise in its INFO chunk.
    expect(doc.page(1)).toEqual({ width: 93, height: 157, dpi: 300, rotation: 270 })
    expect(compare(doc.render(0), reference('mask.pbm')).max).toBe(0)
    const small = doc.render(1, 4)
    expect([small.width, small.height]).toEqual([24, 40])
    expect(compare(crop(small, 1, 0), reference('bundle-2-sub4.ppm.bzz')).mean).toBeLessThan(2)
  })

  it('a standalone IW44 picture file opens as one page', () => {
    // FORM:PM44 (colour) and FORM:BM44 (grey): the chunks of colour.djvu and grey.djvu.
    for (const [file, ref, width, height] of [
      ['colour-pm44.djvu', 'colour.ppm.bzz', 77, 45],
      ['grey-bm44.djvu', 'grey.pgm.bzz', 64, 48],
    ] as const) {
      const doc = openDjvu(fixture(file))
      expect(doc.pageCount).toBe(1)
      expect(doc.page(0)).toEqual({ width, height, dpi: 100, rotation: 0 })
      expect(compare(doc.render(0), reference(ref)).max).toBe(0)
      expect(doc.text(0)).toBe('')
    }
  })

  it('an indirect document says its pages are in other files', () => {
    expect(() => openDjvu(fixture('indirect.djvu'))).toThrow(DjvuIndirectError)
    expect(() => openDjvu(new TextEncoder().encode('not a djvu file at all'))).toThrow(
      DjvuFormatError,
    )
  })

  it('hidden text reads per page', () => {
    const doc = openDjvu(fixture('bundle.djvu'))
    expect(doc.text(0)).toBe('HELLO WORLD.\nAGAIN')
    expect(doc.text(1)).toBe('')
  })

  it('a damaged chunk fails that page, not the document', () => {
    const bytes = fixture('bundle.djvu').slice()
    // Find page 2's Sjbz chunk and scramble it.
    const top = readIff(bytes)
    const forms = top.children!.filter((c) => c.id === 'FORM' && c.form === 'DJVU')
    const sjbz = forms[1]!.children!.find((c) => c.id === 'Sjbz')!
    for (let i = sjbz.start; i < sjbz.end; i++) bytes[i] = (bytes[i]! * 7 + 13) & 255
    const doc = openDjvu(bytes)
    expect(doc.pageCount).toBe(2)
    expect(compare(doc.render(0), reference('mask.pbm')).max).toBe(0)
    expect(() => doc.render(1)).toThrow(DjvuPageError)
    expect(readChunks(bytes, 0, 0)).toEqual([])
  })

  it('hands JPEG layers to the caller and leaves them out without a decoder', () => {
    const doc = openDjvu(fixture('mask.djvu'))
    expect(doc.jpegs(0)).toEqual({})
  })
})
