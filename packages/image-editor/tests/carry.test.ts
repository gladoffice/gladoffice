// SPDX-License-Identifier: Apache-2.0
// The opened file's EXIF, XMP and profile in the saved one (docs/spec/image-editor.md, What a
// file holds beside the picture).
import { readPsd } from 'ag-psd'
import { describe, expect, it } from 'vitest'
import { concat, encodePng } from '@gladoffice/platform/png'
import { jpegMetadata, jpegOrientation } from '@gladoffice/ooxml-repair/jpeg'
import { webpMetadata } from '@gladoffice/ooxml-repair/webp'
import { carried } from '../src/formats/carry'
import { pngParts } from '../src/formats/png-info'
import { encodePsd } from '../src/formats/psd'
import { decodeTiff, encodeTiff } from '../src/formats/tiff'
import { webpLossless } from '../src/formats/webp-lossless'
import {
  ascii,
  exifBlock,
  icc,
  jpegFile,
  page,
  THUMBNAIL,
  tiffBlock,
  XMP_PACKET,
} from './file-parts'
import { solid } from './harness'

const holds = (b: Uint8Array, part: string | Uint8Array) =>
  Buffer.from(b).includes(Buffer.from(part as string))
const picture = solid(5, 3, [10, 200, 30, 128])
const png = encodePng(5, 3, new Uint8Array(picture.data))
const webp = webpLossless(picture)
const photo = jpegFile({ exif: exifBlock(), xmp: XMP_PACKET, icc: icc('p3') })

describe('carried', () => {
  it('EXIF and XMP go into JPEG, WebP and PNG upright and without thumbnails', () => {
    expect(holds(photo, THUMBNAIL)).toBe(true)
    // from a JPEG into each, then from each into a JPEG again
    for (const target of [jpegFile(), webp, png]) {
      const saved = carried(target, photo)
      for (const file of [saved, carried(jpegFile(), saved)]) {
        expect(holds(file, 'Kamera')).toBe(true)
        expect(holds(file, 'dc:title="Harbour"')).toBe(true)
        expect(holds(file, 'tiff:Orientation="1"')).toBe(true)
        expect(holds(file, THUMBNAIL)).toBe(false)
        expect(holds(file, 'Thumbnails')).toBe(false)
      }
      expect(jpegOrientation(carried(jpegFile(), saved))).toBe(1)
    }
    expect(jpegMetadata(carried(jpegFile(), photo))?.kinds).toEqual(['Exif', 'XMP'])
    const extended = carried(webp, photo)
    expect(webpMetadata(extended)?.kinds).toEqual(['Exif', 'XMP'])
    // VP8X: alpha, EXIF and XMP, 5 × 3 px; the size in the RIFF header is the file's
    const head = extended.indexOf('V'.charCodeAt(0), 12)
    expect([...extended.subarray(head + 8, head + 18)]).toEqual([0x1c, 0, 0, 0, 4, 0, 0, 2, 0, 0])
    expect(new DataView(extended.buffer).getUint32(4, true)).toBe(extended.length - 8)
  })

  it('a profile the browser already applied is not written', () => {
    for (const target of [jpegFile(), webp, png])
      expect(holds(carried(target, photo), 'rXYZ')).toBe(false)
    const wide = carried(png, tiffBlock([page(4, 8, [[34675, 7, icc('p3')]])]))
    expect(pngParts(wide).icc).toEqual(icc('p3'))
    // the app's browser converted that PNG; the command line used its samples as stored
    expect(holds(carried(jpegFile(), wide), 'rXYZ')).toBe(false)
    expect(holds(carried(jpegFile(), wide, true), 'rXYZ')).toBe(true)
  })

  it('a TIFF keeps its text tags, XMP and RGB profile', () => {
    const source = tiffBlock([
      page(4, 8, [
        [315, 2, ascii('Ada Lovelace\0')],
        [700, 1, ascii(XMP_PACKET)],
        [34675, 7, icc('p3')],
      ]),
    ])
    for (const compression of ['none', 'lzw', 'deflate'] as const) {
      const saved = carried(encodeTiff(picture, compression), source)
      expect(decodeTiff(saved)).toEqual(picture)
      expect(holds(saved, 'Ada Lovelace')).toBe(true)
      expect(holds(saved, Buffer.from(icc('p3')))).toBe(true)
      expect(holds(saved, 'tiff:Orientation="1"')).toBe(true)
      // and again from the saved file
      expect(holds(carried(encodeTiff(picture), saved), 'Ada Lovelace')).toBe(true)
    }
    const grey = tiffBlock([page(4, 8, [[34675, 7, icc('srgb', 'GRAY')]])])
    expect(carried(encodeTiff(picture), grey)).toEqual(encodeTiff(picture))
  })

  it('a PSD keeps its RGB profile', () => {
    const psd = encodePsd(
      [{ name: 'a', visible: true, opacity: 1, pixels: picture }],
      5,
      3,
      picture,
    )
    const once = carried(psd, tiffBlock([page(4, 8, [[34675, 7, icc('p3')]])]))
    const twice = carried(psd, once)
    for (const file of [once, twice]) {
      const read = readPsd(file, { useImageData: true })
      expect(new Uint8Array(read.imageResources!.iccProfile!)).toEqual(icc('p3'))
      expect(read.children).toHaveLength(1)
    }
  })

  it('a source without them, or damaged, leaves the encoded bytes as they are', () => {
    expect(carried(png, jpegFile())).toBe(png)
    expect(carried(png, png)).toBe(png)
    const cut = concat([ascii('8BPS'), new Uint8Array(20)])
    expect(carried(png, cut)).toBe(png)
  })
})
