// SPDX-License-Identifier: Apache-2.0
// The opened file's EXIF, XMP and profile in the saved one (docs/spec/image-editor.md, What a
// file holds beside the picture).
import { readPsd, writePsdUint8Array } from 'ag-psd'
import { zlibSync } from 'fflate'
import UTIF from 'utif2'
import { describe, expect, it } from 'vitest'
import { concat, encodePng, pngChunk } from '@gladoffice/platform/png'
import { jpegMetadata, jpegOrientation } from '@gladoffice/ooxml-repair/jpeg'
import { webpMetadata } from '@gladoffice/ooxml-repair/webp'
import { carried } from '../src/formats/carry'
import {
  gladImageEntries,
  packGladImage,
  readGladImage,
  unpackGladImage,
} from '../src/formats/gladimage'
import { pngParts, withChunksAfterHead } from '../src/formats/png-info'
import { tiffAt } from '../src/formats/ifd'
import { finish } from '../src/formats/finish'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { decodeTiff, encodeTiff } from '../src/formats/tiff'
import { webpLossless } from '../src/formats/webp-lossless'
import {
  adobeRgbExif,
  ascii,
  exifBlock,
  icc,
  jpegFile,
  page,
  resource,
  THUMBNAIL,
  tiffBlock,
  XMP_PACKET,
} from './file-parts'
import { solid } from './harness'

const IPTC = concat([[0x1c, 2, 0x78, 0, 4], ascii('Pier')])
const RDF =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description rdf:about="" dc:title="Harbour"/></rdf:RDF></x:xmpmeta>'
const holds = (b: Uint8Array, part: string | Uint8Array) =>
  Buffer.from(b).includes(Buffer.from(part as string))
const picture = solid(5, 3, [10, 200, 30, 128])
const png = encodePng(5, 3, new Uint8Array(picture.data))
const webp = webpLossless(picture)
const photo = jpegFile({ exif: exifBlock(), xmp: XMP_PACKET, icc: icc('p3') })

describe('carried', () => {
  it('the place of the subject goes once the picture was cut or turned', () => {
    const area = Uint8Array.of(9, 0, 8, 0, 7, 0, 6, 0)
    // the directories start at 8 and 38
    const exif = (orientation: number) =>
      tiffBlock([
        [
          [0x112, 3, orientation],
          [0x8769, 4, 38],
        ],
        [
          [0x9209, 3, 16],
          [0x9214, 3, area],
          [0xa214, 3, 5],
          [0xa402, 3, 1],
        ],
      ])
    const xmp =
      '<x:xmpmeta><rdf:Description dc:title="Harbour"><exif:SubjectArea><rdf:Seq><rdf:li>9</rdf:li>' +
      '</rdf:Seq></exif:SubjectArea></rdf:Description></x:xmpmeta>'
    const tags = (orientation: number, moved: boolean) => {
      const saved = carried(jpegFile(), jpegFile({ exif: exif(orientation), xmp }), false, moved)
      expect(holds(saved, 'Harbour')).toBe(true)
      const { tiff, first } = tiffAt(saved, Buffer.from(saved).indexOf('II*'))!
      const sub = tiff.nums(tiff.ifd(first)!.entries.get(0x8769))[0]!
      return [[...tiff.ifd(tiff.base + sub)!.entries.keys()], holds(saved, 'exif:SubjectArea')]
    }
    expect(tags(1, false)).toEqual([[0x9209, 0x9214, 0xa214, 0xa402], true])
    expect(tags(1, true)).toEqual([[0x9209, 0xa402], false])
    // the camera's own turn, which the saved picture has in its pixels
    expect(tags(6, false)).toEqual([[0x9209, 0xa402], false])
  })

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

  it('a .gladimage states sRGB, or holds the profile and gives it back', () => {
    const layer = { name: 'a', visible: true, opacity: 1, pixels: picture }
    const plain = packGladImage(gladImageEntries({ width: 5, height: 3, layers: [layer] }))
    const manifest = (zip: Uint8Array) =>
      JSON.parse(new TextDecoder().decode(unpackGladImage(zip).get('image.json')))
    expect(manifest(plain).color).toBe('srgb')
    // the browser converted the photo's samples: sRGB is what they are
    expect(carried(plain, photo)).toEqual(plain)
    const wide = carried(plain, tiffBlock([page(4, 8, [[34675, 7, icc('p3')]])]))
    expect(manifest(wide).color).toMatch(/^media\/[0-9a-f]{16}\.icc$/)
    expect(readGladImage(unpackGladImage(wide)).layers).toHaveLength(1)
    // into the next save of it, and out into another format
    expect(carried(plain, wide)).toEqual(wide)
    expect(pngParts(carried(png, wide)).icc).toEqual(icc('p3'))
    const files = unpackGladImage(wide)
    files.delete(manifest(wide).color)
    expect(() => readGladImage(files)).toThrow(manifest(wide).color)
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

  it("a PSD keeps its resolution, XMP, EXIF and IPTC beside the editor's own XMP", () => {
    const layers = [{ name: 'a', visible: true, opacity: 1, pixels: picture }]
    const source = writePsdUint8Array({
      width: 5,
      height: 3,
      imageData: picture,
      imageResources: {
        resolutionInfo: {
          horizontalResolution: 300,
          horizontalResolutionUnit: 'PPI',
          widthUnit: 'Inches',
          verticalResolution: 300,
          verticalResolutionUnit: 'PPI',
          heightUnit: 'Inches',
        },
        xmpMetadata: RDF,
        exifData: exifBlock(),
        iptcData: IPTC,
      },
    })
    const once = carried(encodePsd(layers, 5, 3, picture, 'xuan'), source)
    // the paper changed: the first one's name must not stay beside it
    const twice = carried(encodePsd(layers, 5, 3, picture, 'pastel'), once)
    const plain = carried(encodePsd(layers, 5, 3, picture), once)
    for (const [file, paper] of [
      [once, 'xuan'],
      [twice, 'pastel'],
      [plain, undefined],
    ] as const) {
      const r = readPsd(file, { useImageData: true }).imageResources!
      expect(r.resolutionInfo!.horizontalResolution).toBe(300)
      expect(r.xmpMetadata).toContain('Harbour')
      expect(holds(r.exifData!, 'Kamera')).toBe(true)
      expect(new Uint8Array(r.iptcData!)).toEqual(IPTC)
      expect(decodePsd(file).paper).toBe(paper)
      expect(r.xmpMetadata!.match(/gladoffice:paper>/g) ?? []).toHaveLength(paper ? 2 : 0)
    }
  })

  it('A greyscale TIFF keeps transparency and grey levels after an edit', () => {
    for (const bits of [8, 16]) {
      const strip = Uint8Array.from(
        [20, 255, 64, 128, 12, 0].flatMap((v) => (bits === 8 ? [v] : [v, v])),
      )
      const source = new Uint8Array(1000 + strip.length)
      source.set(
        new Uint8Array(
          UTIF.encode([
            {
              t256: [3],
              t257: [1],
              t258: [bits, bits],
              t259: [1],
              t262: [1],
              t273: [1000],
              t277: [2],
              t278: [1],
              t279: [strip.length],
              t284: [1],
              t338: [2],
            } as never,
          ]),
        ),
      )
      source.set(strip, 1000)
      const pixels = decodeTiff(source)
      pixels.data.set([250, 0, 0, 255])
      expect([...decodeTiff(encodeTiff(pixels)).data]).toEqual([
        250, 0, 0, 255, 64, 64, 64, 128, 12, 12, 12, 0,
      ])
    }
  })

  it('A TIFF with associated alpha keeps its colours after an edit', () => {
    const source = UTIF.encodeImage(Uint8Array.of(60, 30, 10, 128, 0, 0, 0, 255), 2, 1, {
      t338: [1],
    } as never)
    const pixels = decodeTiff(new Uint8Array(source))
    pixels.data.set([255, 0, 0, 255], 4)
    expect([...decodeTiff(encodeTiff(pixels)).data]).toEqual([120, 60, 20, 128, 255, 0, 0, 255])
  })

  it('An upright JPEG exchanges JFIF and EXIF resolution together', () => {
    const exif = new Uint8Array(
      UTIF.encode([{ t274: [6], t282: [[200, 1]], t283: [[100, 1]], t296: [2] } as never]),
    )
    const source = jpegFile({ exif })
    source.set([1, 0, 200, 0, 100], 13)
    const saved = carried(jpegFile(), source)
    expect([...saved.subarray(13, 18)]).toEqual([1, 0, 100, 0, 200])
    const [read] = UTIF.decode(saved.slice(Buffer.from(saved).indexOf('MM')).buffer)
    expect([read!.t274, read!.t282, read!.t283]).toEqual([[1], [[100, 1]], [[200, 1]]])
    expect(carried(jpegFile(), saved)).toEqual(saved)
  })

  it('an upright TIFF keeps the print size of a rotated scan', () => {
    const source = new Uint8Array(
      UTIF.encodeImage(new Uint8Array(picture.data), picture.width, picture.height, {
        t274: [6],
        t282: [[200, 1]],
        t283: [[100, 1]],
        t296: [2],
      } as unknown as Parameters<typeof UTIF.encodeImage>[3]),
    )
    const upright = decodeTiff(source)
    const saved = carried(encodeTiff(upright), source)
    const [read] = UTIF.decode(saved.slice().buffer)
    expect([read!.t282, read!.t283, read!.t296]).toEqual([[[100, 1]], [[200, 1]], [2]])
    expect(decodeTiff(saved)).toEqual(upright)
  })

  it('an upright PNG keeps the print size of a rotated scan', () => {
    const source = withChunksAfterHead(png, [
      pngChunk('eXIf', exifBlock()),
      pngChunk('pHYs', [0, 0, 30, 194, 0, 0, 15, 97, 1]),
    ])
    const upright = encodePng(3, 5, new Uint8Array(picture.data))
    const saved = carried(upright, source, true)
    expect(pngParts(saved).density).toEqual(Uint8Array.of(0, 0, 15, 97, 0, 0, 30, 194, 1))
  })

  it('a PNG and a JPEG keep their dots per inch', () => {
    // 11811 to the metre are 300 to the inch
    const dots = pngChunk('pHYs', Uint8Array.of(0, 0, 0x2e, 0x23, 0, 0, 0x2e, 0x23, 1))
    const pngDpi = withChunksAfterHead(png, [dots])
    expect(carried(png, pngDpi)).toEqual(pngDpi)
    const jpegDpi = jpegFile()
    jpegDpi.set([1, 1, 44, 1, 44], 13)
    expect(carried(jpegFile(), jpegDpi)).toEqual(jpegDpi)
    // each format has its own way to say it
    expect(carried(png, jpegDpi)).toEqual(png)
    expect(carried(jpegFile(), pngDpi)).toEqual(jpegFile())
  })

  it("a JPEG keeps its IPTC, without Photoshop's other data", () => {
    const from = jpegFile({
      photoshop: concat([resource(1036, THUMBNAIL), resource(1028, IPTC)]),
    })
    const saved = carried(jpegFile(), from)
    expect(holds(saved, IPTC)).toBe(true)
    expect(holds(saved, THUMBNAIL)).toBe(false)
    expect(carried(jpegFile(), saved)).toEqual(saved)
  })

  it("a TIFF keeps its resolution in the saved file's byte order", () => {
    const rational = (n: number) => Uint8Array.of(n & 255, n >> 8, 0, 0, 1, 0, 0, 0)
    const source = tiffBlock([
      page(4, 8, [
        [282, 5, rational(300)],
        [283, 5, rational(600)],
        [296, 3, 2],
      ]),
    ])
    // the count of a RATIONAL is of pairs, not of bytes
    const view = new DataView(source.buffer)
    view.setUint32(8 + 2 + 3 * 12 + 4, 1, true)
    view.setUint32(8 + 2 + 4 * 12 + 4, 1, true)
    const saved = carried(encodeTiff(picture), source)
    const [read] = UTIF.decode(saved.slice().buffer)
    expect([read!.t282, read!.t283, read!.t296]).toEqual([[[300, 1]], [[600, 1]], [2]])
    expect(decodeTiff(saved)).toEqual(picture)
  })

  it('XMP and EXIF say nothing of parts and colours the saved file has not', () => {
    const xmp =
      '<x:xmpmeta><rdf:RDF><rdf:Description dc:title="Harbour" GCamera:MotionPhoto="1" ' +
      'GCamera:MotionPhotoVersion="1" hdrgm:Version="1.0"><Container:Directory><rdf:Seq>' +
      '<Item:Semantic>GainMap</Item:Semantic></rdf:Seq></Container:Directory>' +
      '</rdf:Description></rdf:RDF></x:xmpmeta>'
    const saved = carried(jpegFile(), jpegFile({ xmp }))
    expect(holds(saved, 'Harbour')).toBe(true)
    for (const gone of ['MotionPhoto', 'hdrgm', 'Container', 'GainMap'])
      expect(holds(saved, gone), gone).toBe(false)
    // the browser converted the pixels to sRGB by the profile
    const adobe = carried(jpegFile(), jpegFile({ exif: adobeRgbExif(), icc: icc('p3') }))
    expect(holds(adobe, 'R03')).toBe(false)
    expect(holds(adobe, Uint8Array.of(0x01, 0xa0, 3, 0, 1, 0, 0, 0, 1, 0))).toBe(true)
    // without a profile nothing was converted, and the tag stays true
    expect(holds(carried(jpegFile(), jpegFile({ exif: adobeRgbExif() })), 'R03')).toBe(true)
  })

  it('XMP keeps who made the picture and no words or pictures of its layers', () => {
    const bag = (tag: string, body: string) =>
      `<${tag}><rdf:Bag><rdf:li rdf:parseType="Resource">${body}</rdf:li></rdf:Bag></${tag}>`
    const words = '<photoshop:LayerText>Secret</photoshop:LayerText>'
    const xmp =
      '<x:xmpmeta><rdf:RDF><rdf:Description dc:creator="Ada" ' +
      `photoshop:History="typed 'Secret' once"><xmpRights:Marked>True</xmpRights:Marked>` +
      bag('photoshop:TextLayers', words) +
      bag('photoshop:DocumentAncestors', 'Secret') +
      bag('xmpMM:Ingredients', '<stRef:filePath>Secret.psd</stRef:filePath>') +
      bag('xmpMM:Manifest', '<stRef:filePath>Secret.psd</stRef:filePath>') +
      bag('xmpMM:Pantry', bag('photoshop:TextLayers', words)) +
      '<photoshop:History>Secret</photoshop:History>' +
      '<dc:rights>All reserved</dc:rights></rdf:Description></rdf:RDF></x:xmpmeta>'
    const saved = carried(jpegFile(), jpegFile({ xmp }))
    for (const kept of ['Ada', 'xmpRights:Marked>True', 'All reserved'])
      expect(holds(saved, kept), kept).toBe(true)
    expect(holds(saved, 'Secret')).toBe(false)
  })

  it('a PNG saved as PNG keeps its other texts and the same of its XMP', () => {
    const xmp = ascii(
      '<rdf:Description dc:creator="Ada" tiff:Orientation="6"><photoshop:TextLayers>Secret' +
        '</photoshop:TextLayers></rdf:Description>',
    )
    const note = pngChunk('tEXt', ascii('Comment\0Pier at dawn'))
    for (const [packed, body] of [
      [0, xmp],
      [1, zlibSync(xmp)],
    ] as const) {
      const chunk = concat([ascii('XML:com.adobe.xmp'), [0, packed, 0], ascii('en\0XMP\0'), body])
      const source = withChunksAfterHead(png, [pngChunk('iTXt', chunk), note])
      const done = finish({ bytes: png, source, info: undefined, paper: 'smooth' })
      const saved = (done as { bytes: Uint8Array }).bytes
      const kept = '<rdf:Description dc:creator="Ada" tiff:Orientation="1"></rdf:Description>'
      expect(Buffer.from(pngParts(saved).xmp!).toString()).toBe(kept)
      expect(Buffer.from(saved).toString('latin1').split('adobe.xmp')).toHaveLength(2)
      expect(holds(saved, note)).toBe(true)
    }
  })

  it("the browser's own sRGB profile gives way to the carried one", () => {
    const wide = tiffBlock([page(4, 8, [[34675, 7, icc('p3')]])])
    const count = (b: Uint8Array) => Buffer.from(b).toString('latin1').split('rXYZ').length - 1
    // Chromium's and Safari's canvases write one into a JPEG and a WebP
    const jpeg = carried(jpegFile({ icc: icc('srgb') }), wide)
    expect(count(jpeg)).toBe(1)
    expect(holds(jpeg, Buffer.from(icc('p3')))).toBe(true)
    const own = carried(webp, tiffBlock([page(4, 8, [[34675, 7, icc('srgb')]])]))
    const both = carried(own, wide)
    expect(count(both)).toBe(1)
    expect(holds(both, Buffer.from(icc('p3')))).toBe(true)
    const srgb = concat([png.subarray(0, 33), pngChunk('sRGB', [0]), png.subarray(33)])
    expect(holds(carried(srgb, wide), 'sRGB')).toBe(false)
  })

  it('a source without them, or damaged, leaves the encoded bytes as they are', () => {
    expect(carried(png, jpegFile())).toBe(png)
    expect(carried(png, png)).toBe(png)
    const cut = concat([ascii('8BPS'), new Uint8Array(20)])
    expect(carried(png, cut)).toBe(png)
  })
})
