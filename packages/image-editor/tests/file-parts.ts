// SPDX-License-Identifier: Apache-2.0
// Small files built by hand for losses.test.ts, carry.test.ts and open-notices.test.ts: an ICC
// profile, a TIFF (and so an EXIF block), a JPEG header and the boxes of an AVIF.
import { zlibSync } from 'fflate'
import { concat, pngChunk } from '@gladoffice/platform/png'

export const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const be32 = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]

const PRIMARIES = {
  srgb: [
    [0.4361, 0.2225, 0.0139],
    [0.3851, 0.7169, 0.0971],
    [0.1431, 0.0606, 0.7141],
  ],
  p3: [
    [0.5151, 0.2412, -0.0011],
    [0.292, 0.6922, 0.0419],
    [0.1571, 0.0666, 0.7841],
  ],
}

/** an ICC profile of `space` with the three colorants of `primaries` */
export function icc(primaries: keyof typeof PRIMARIES, space = 'RGB '): Uint8Array {
  const out = new Uint8Array(132 + 36 + 60)
  const view = new DataView(out.buffer)
  out.set(ascii(space), 16)
  view.setUint32(128, 3)
  ;['rXYZ', 'gXYZ', 'bXYZ'].forEach((tag, i) => {
    const at = 168 + i * 20
    out.set(ascii(tag), 132 + i * 12)
    view.setUint32(136 + i * 12, at)
    view.setUint32(140 + i * 12, 20)
    out.set(ascii('XYZ '), at)
    PRIMARIES[primaries][i]!.forEach((v, k) => view.setInt32(at + 8 + k * 4, v * 65536))
  })
  return out
}

/** a PNG's chunk of `profile` */
export const iccp = (profile: Uint8Array) =>
  pngChunk('iCCP', concat([ascii('P\0\0'), zlibSync(profile)]))

/** a tag, its field type (2 text, 3 SHORT, 4 LONG, 7 bytes) and its value */
type Tag = [number, number, number | Uint8Array]

/** a little-endian TIFF block of the directories in `dirs`, one after another, then `tail` */
export function tiffBlock(dirs: Tag[][], tail: Uint8Array = new Uint8Array()): Uint8Array {
  const sizes = dirs.map((d) => 6 + d.length * 12)
  let data = 8 + sizes.reduce((a, b) => a + b, 0) + tail.length
  const values: Uint8Array[] = []
  const out: Uint8Array[] = [Uint8Array.of(0x49, 0x49, 42, 0, 8, 0, 0, 0)]
  let at = 8
  dirs.forEach((dir, i) => {
    at += sizes[i]!
    const b = new Uint8Array(sizes[i]!)
    const view = new DataView(b.buffer)
    view.setUint16(0, dir.length, true)
    dir.forEach(([tag, type, value], k) => {
      const e = 2 + k * 12
      view.setUint16(e, tag, true)
      view.setUint16(e + 2, type, true)
      // a DOUBLE has eight bytes
      const count = typeof value === 'number' ? 1 : value.length / (type === 12 ? 8 : 1)
      view.setUint32(e + 4, count, true)
      if (typeof value === 'number') view.setUint32(e + 8, value, true)
      else if (value.length <= 4) b.set(value, e + 8)
      else {
        view.setUint32(e + 8, data, true)
        values.push(value)
        data += value.length
      }
    })
    if (i < dirs.length - 1) view.setUint32(b.length - 4, at, true)
    out.push(b)
  })
  return concat([...out, tail, ...values])
}

/** one page's directory of a `side` px square picture of `bits` bits a sample */
export const page = (side: number, bits = 8, more: Tag[] = []): Tag[] =>
  [[256, 3, side], [257, 3, side], [258, 3, bits], ...more].sort(
    (a, b) => (a[0] as number) - (b[0] as number),
  ) as Tag[]

/** the bytes of the thumbnail in `exifBlock` */
export const THUMBNAIL = ascii('THUMBNAIL')

/** an EXIF block: turned (orientation 6), made by "Kamera", with a thumbnail */
export function exifBlock(): Uint8Array {
  const dirs = (at: number): Tag[][] => [
    [
      [0x10f, 2, ascii('Kamera\0')],
      [0x112, 3, 6],
    ],
    [
      [0x201, 4, at],
      [0x202, 4, THUMBNAIL.length],
    ],
  ]
  const at = tiffBlock(dirs(0)).length - 'Kamera\0'.length
  return tiffBlock(dirs(at), THUMBNAIL)
}

/** an EXIF block that says Adobe RGB: ColorSpace 0xFFFF, interoperability R03 */
export const adobeRgbExif = (): Uint8Array =>
  // the directories start at 8, 26 and 56
  tiffBlock([
    [[0x8769, 4, 26]],
    [
      [0xa001, 3, 0xffff],
      [0xa005, 4, 56],
    ],
    [[1, 2, ascii('R03\0')]],
  ])

/** a Photoshop image resource */
export const resource = (id: number, data: Uint8Array): Uint8Array =>
  concat([
    ascii('8BIM'),
    [id >> 8, id & 255, 0, 0],
    be32(data.length),
    data,
    data.length & 1 ? [0] : [],
  ])

export const XMP_PACKET =
  '<x:xmpmeta><rdf:Description tiff:Orientation="6" dc:title="Harbour"><xmp:Thumbnails>AAAA</xmp:Thumbnails></rdf:Description></x:xmpmeta>'

const segment = (marker: number, body: Uint8Array) =>
  concat([[0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255], body])

/** a JPEG's segments round no picture data: JFIF, then the parts given; `components` 4 is CMYK */
export function jpegFile(
  parts: { exif?: Uint8Array; xmp?: string; icc?: Uint8Array; photoshop?: Uint8Array } = {},
  components = 3,
): Uint8Array {
  return concat([
    [0xff, 0xd8],
    segment(0xe0, ascii('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
    ...(parts.exif ? [segment(0xe1, concat([ascii('Exif\0\0'), parts.exif]))] : []),
    ...(parts.xmp ? [segment(0xe1, ascii(`http://ns.adobe.com/xap/1.0/\0${parts.xmp}`))] : []),
    ...(parts.icc ? [segment(0xe2, concat([ascii('ICC_PROFILE\0'), [1, 1], parts.icc]))] : []),
    ...(parts.photoshop
      ? [segment(0xed, concat([ascii('Photoshop 3.0\0'), parts.photoshop]))]
      : []),
    segment(0xc0, Uint8Array.of(8, 0, 1, 0, 1, components, 1, 0x11, 0)),
    segment(0xda, Uint8Array.of(1, 1, 0, 0, 63, 0)),
    [0xff, 0xd9],
  ])
}

/** a box of an AVIF */
export const box = (type: string, ...parts: Uint8Array[]): Uint8Array => {
  const body = concat(parts)
  return concat([be32(body.length + 8), ascii(type), body])
}
const zeros = (n: number) => new Uint8Array(n)

/** an AVIF's boxes, no picture data: its brand, properties and the types of its items */
export const avifFile = (brand: 'avif' | 'avis', properties: Uint8Array[], items: string[]) =>
  concat([
    box('ftyp', ascii(brand), zeros(4)),
    box(
      'meta',
      zeros(4),
      box(
        'iinf',
        zeros(6),
        ...items.map((t) => box('infe', Uint8Array.of(2, 0, 0, 0, 0, 1, 0, 0), ascii(`${t}\0`))),
      ),
      box('iprp', box('ipco', ...properties)),
    ),
  ])
