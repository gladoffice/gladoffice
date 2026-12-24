// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { MAX_XML_PART_BYTES, PartTooLargeError, assertXmlPartsWithinLimit } from '../src/zip-parts'
import { toZip64 } from './zip64'

/** Sets a part's declared uncompressed size in both of its headers. */
function declare(zip: Uint8Array, name: string, size: number): Uint8Array {
  const bytes = zip.slice()
  const view = new DataView(bytes.buffer)
  let eocd = bytes.length - 22
  while (view.getUint32(eocd, true) !== 0x06054b50) eocd--
  let pos = view.getUint32(eocd + 16, true)
  for (let i = 0; i < view.getUint16(eocd + 10, true); i++) {
    const nameLength = view.getUint16(pos + 28, true)
    const entry = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLength))
    if (entry === name) {
      view.setUint32(pos + 24, size, true)
      view.setUint32(view.getUint32(pos + 42, true) + 22, size, true)
    }
    pos += 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true)
  }
  return bytes
}

const deck = () =>
  zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    '_rels/.rels': strToU8('<Relationships/>'),
    'ppt/slides/slide1.xml': strToU8('<p:sld/>'),
    'ppt/media/image1.png': new Uint8Array(16),
  })

describe('XML part limit', () => {
  it('an XML part over 64 MiB is refused before the engines', () => {
    expect(MAX_XML_PART_BYTES).toBe(64 * 1024 * 1024)
    expect(() => assertXmlPartsWithinLimit(deck())).not.toThrow()
    const big = declare(deck(), 'ppt/slides/slide1.xml', MAX_XML_PART_BYTES + 1)
    expect(() => assertXmlPartsWithinLimit(big)).toThrow(PartTooLargeError)
    try {
      assertXmlPartsWithinLimit(big)
    } catch (error) {
      expect(error).toMatchObject({
        name: 'PartTooLargeError',
        part: 'ppt/slides/slide1.xml',
        limit: MAX_XML_PART_BYTES,
      })
    }
    for (const name of ['_rels/.rels', '[Content_Types].xml'])
      expect(() => assertXmlPartsWithinLimit(declare(deck(), name, 400_000_000))).toThrow(
        PartTooLargeError,
      )
    expect(() =>
      assertXmlPartsWithinLimit(declare(deck(), 'ppt/slides/slide1.xml', MAX_XML_PART_BYTES)),
    ).not.toThrow()
  })

  it('an XML part over 64 MiB is refused in a ZIP64 file too', () => {
    const big = declare(deck(), 'ppt/slides/slide1.xml', MAX_XML_PART_BYTES + 1)
    expect(() => assertXmlPartsWithinLimit(toZip64(big))).toThrow(PartTooLargeError)
    expect(() => assertXmlPartsWithinLimit(toZip64(deck()))).not.toThrow()
  })

  it('media parts keep the engines’ limits', () => {
    const media = declare(deck(), 'ppt/media/image1.png', 400_000_000)
    expect(() => assertXmlPartsWithinLimit(media)).not.toThrow()
  })

  it('leaves files it cannot read to the engines', () => {
    expect(() => assertXmlPartsWithinLimit(new Uint8Array(0))).not.toThrow()
    expect(() => assertXmlPartsWithinLimit(strToU8('not a zip at all'))).not.toThrow()
    expect(() => assertXmlPartsWithinLimit(deck().slice(0, 40))).not.toThrow()
  })

  it('takes another limit', () => {
    expect(() => assertXmlPartsWithinLimit(deck(), 4)).toThrow(PartTooLargeError)
  })
})
