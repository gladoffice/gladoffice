// SPDX-License-Identifier: Apache-2.0
// docs/spec/image-editor.md, Full image editor → Formats: TGA, camera RAW previews, ICO
// and BMP out, and the first bytes of the new formats (pure code, synthetic files)
import { describe, expect, it } from 'vitest'
import { encodeBmp } from '../src/formats/bmp'
import { encodeIco } from '../src/formats/ico'
import { rawPreview } from '../src/formats/raw-preview'
import { sniffExtra } from '../src/formats/sniff'
import { decodeTga, encodeTga } from '../src/formats/tga'
import { blank, type Pixels } from '../src/pixels'

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))
const u16 = (v: number) => [v & 255, (v >> 8) & 255]
const u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]
const be32 = (v: number) => [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]

function pattern(w: number, h: number, alpha?: (x: number, y: number) => number): Pixels {
  const p = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      // runs of equal pixels on the left, noise on the right: both RLE packet kinds
      p.data.set(
        x < 3
          ? [10, 20, 30, alpha?.(0, y) ?? 255]
          : [x * 37, y * 51, (x * y * 13) & 255, alpha?.(x, y) ?? 255],
        (y * w + x) * 4,
      )
  return p
}

/** a hand-written TGA: 18-byte header, optional colour map, pixel data */
function tga(
  type: number,
  w: number,
  h: number,
  depth: number,
  descriptor: number,
  data: number[],
  map?: { depth: number; entries: number[] },
) {
  const header = [
    0,
    map ? 1 : 0,
    type,
    ...u16(0),
    ...u16(map ? map.entries.length / (map.depth / 8) : 0),
    map?.depth ?? 0,
  ]
  header.push(...u16(0), ...u16(0), ...u16(w), ...u16(h), depth, descriptor)
  return new Uint8Array([...header, ...(map?.entries ?? []), ...data])
}

/** a fake baseline JPEG of the given size and byte length, with an optional EXIF orientation */
function jpeg(
  w: number,
  h: number,
  length: number,
  options: { sof?: number; orientation?: number } = {},
): number[] {
  const out = [0xff, 0xd8]
  if (options.orientation) {
    // APP1 Exif: a big-endian TIFF with IFD0 holding Orientation
    const tiff = [
      ...ascii('MM'),
      0,
      42,
      ...be32(8),
      0,
      1,
      0x01,
      0x12,
      0,
      3,
      ...be32(1),
      0,
      options.orientation,
      0,
      0,
      ...be32(0),
    ]
    const body = [...ascii('Exif'), 0, 0, ...tiff]
    out.push(0xff, 0xe1, ((body.length + 2) >> 8) & 255, (body.length + 2) & 255, ...body)
  }
  out.push(
    0xff,
    options.sof ?? 0xc0,
    0,
    17,
    8,
    (h >> 8) & 255,
    h & 255,
    (w >> 8) & 255,
    w & 255,
    3,
    1,
    0x22,
    0,
    2,
    0x11,
    1,
    3,
    0x11,
    1,
  )
  out.push(0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0)
  while (out.length < length - 2) out.push(0x55)
  out.push(0xff, 0xd9)
  return out
}

/** a little-endian TIFF assembled at fixed offsets */
class Tiff {
  bytes: number[]
  constructor(size: number, magic = [0x49, 0x49, 42, 0]) {
    this.bytes = new Array(size).fill(0)
    this.put(0, [...magic, ...u32(8)])
  }
  put(at: number, data: number[]) {
    this.bytes.splice(at, data.length, ...data)
  }
  /** an IFD: entries [tag, type, count, value or offset] */
  ifd(at: number, entries: [number, number, number, number][], next = 0) {
    const out = [...u16(entries.length)]
    for (const [tag, type, count, value] of entries)
      out.push(
        ...u16(tag),
        ...u16(type),
        ...u32(count),
        ...(type === 3 && count === 1 ? [...u16(value), 0, 0] : u32(value)),
      )
    out.push(...u32(next))
    this.put(at, out)
  }
  get u8() {
    return new Uint8Array(this.bytes)
  }
}

/** an ISO base media box */
const box = (type: string, ...payload: number[][]) => {
  const body = payload.flat()
  return [...be32(body.length + 8), ...ascii(type), ...body]
}

describe('formats (full editor)', () => {
  it('A 16-bit TGA keeps its declared alpha bit after an edit', () => {
    const data = [0, 252, 31, 0, 0, 128]
    const pixels = decodeTga(tga(2, 3, 1, 16, 0x21, data))
    pixels.data.set([0, 255, 0, 255], 8)
    expect([...decodeTga(encodeTga(pixels)).data]).toEqual([
      255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 255,
    ])
    expect(decodeTga(tga(2, 3, 1, 16, 0x20, data)).data[7]).toBe(255)
  })

  it('TGA round-trips the pixels, compressed and not, with and without alpha', () => {
    const solid = pattern(7, 5)
    const clear = pattern(7, 5, (x, y) => (x + y) * 20)
    for (const p of [solid, clear]) {
      const bytes = encodeTga(p)
      expect(bytes[2]).toBe(10) // run-length true colour
      expect(bytes[16]).toBe(p === solid ? 24 : 32)
      expect(bytes.length).toBeLessThan(18 + 26 + 7 * 5 * 4) // the runs packed
      expect(String.fromCharCode(...bytes.subarray(bytes.length - 18, bytes.length - 2))).toBe(
        'TRUEVISION-XFILE',
      )
      const back = decodeTga(bytes)
      expect([back.width, back.height]).toEqual([7, 5])
      expect([...back.data]).toEqual([...p.data])
    }

    // uncompressed 32-bit, bottom-up (the TGA default), BGRA
    const rows: number[] = []
    for (let y = 4; y >= 0; y--)
      for (let x = 0; x < 7; x++) {
        const [r, g, b, a] = clear.data.subarray((y * 7 + x) * 4, (y * 7 + x) * 4 + 4)
        rows.push(b!, g!, r!, a!)
      }
    expect([...decodeTga(tga(2, 7, 5, 32, 8, rows)).data]).toEqual([...clear.data])

    // uncompressed 24-bit, top-down, BGR
    const bgr: number[] = []
    for (let i = 0; i < 35; i++)
      bgr.push(solid.data[i * 4 + 2]!, solid.data[i * 4 + 1]!, solid.data[i * 4]!)
    expect([...decodeTga(tga(2, 7, 5, 24, 0x20, bgr)).data]).toEqual([...solid.data])

    // 8-bit grey, run-length: a run of 3 × 200 and 2 raw values, top-down
    const grey = decodeTga(tga(11, 5, 1, 8, 0x20, [0x82, 200, 0x01, 7, 9]))
    expect([...grey.data]).toEqual([
      200, 200, 200, 255, 200, 200, 200, 255, 200, 200, 200, 255, 7, 7, 7, 255, 9, 9, 9, 255,
    ])

    // colour-mapped (24-bit map), uncompressed and run-length, right-to-left
    const map = { depth: 24, entries: [0, 0, 255, 0, 255, 0] } // red, green (BGR)
    const mapped = decodeTga(tga(1, 3, 1, 8, 0x20 | 0x10, [0, 1, 1], map))
    expect([...mapped.data]).toEqual([0, 255, 0, 255, 0, 255, 0, 255, 255, 0, 0, 255])
    const mappedRle = decodeTga(tga(9, 3, 1, 8, 0x20, [0x82, 1], map))
    expect([...mappedRle.data]).toEqual([0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255])

    // a broken file says so
    expect(() => decodeTga(new Uint8Array([0, 0, 2]))).toThrow(/TGA/)
    expect(() => decodeTga(tga(2, 7, 5, 32, 8, rows.slice(0, 20)))).toThrow(/TGA/)
    expect(() => decodeTga(tga(10, 7, 5, 32, 8, [0xff, 1, 2]))).toThrow(/TGA/)
  })

  it('the first bytes tell TGA, PDF, camera RAW and JPEG XL', () => {
    const bytes = (...parts: (string | number[])[]) =>
      new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? ascii(p) : p)))
    expect(sniffExtra(bytes('%PDF-1.7\n%'))).toBe('pdf')
    expect(sniffExtra(bytes([0xff, 0x0a, 0xfa, 0x1f]))).toBe('jxl')
    expect(sniffExtra(bytes([0, 0, 0, 12], 'JXL ', [13, 10, 0x87, 10]))).toBe('jxl')

    // camera RAW by its signatures
    expect(sniffExtra(bytes([0, 0, 0, 24], 'ftypcrx ', [0, 0, 0, 1], 'crx isom'))).toBe('raw')
    expect(sniffExtra(bytes('FUJIFILMCCD-RAW 0201FF383501'))).toBe('raw')
    expect(sniffExtra(bytes('IIRO', [8, 0, 0, 0]))).toBe('raw')
    expect(sniffExtra(bytes('IIU\0', [8, 0, 0, 0]))).toBe('raw')
    expect(sniffExtra(bytes('II*\0', [16, 0, 0, 0], 'CR', [2, 0]))).toBe('raw')
    // TIFF-based: DNGVersion, or a camera make with the raw data in SubIFDs
    const dng = new Tiff(64)
    dng.ifd(8, [[0xc612, 1, 4, 0x00000401]])
    expect(sniffExtra(dng.u8)).toBe('raw')
    const nef = new Tiff(96)
    nef.ifd(8, [
      [0x10f, 2, 6, 64],
      [0x14a, 4, 1, 80],
    ])
    nef.put(64, ascii('NIKON\0'))
    expect(sniffExtra(nef.u8)).toBe('raw')
    // a plain TIFF (even one from a scanner of a camera maker) stays TIFF
    const plain = new Tiff(96)
    plain.ifd(8, [
      [0x10f, 2, 6, 64],
      [0x100, 3, 1, 1],
    ])
    plain.put(64, ascii('Canon\0'))
    expect(sniffExtra(plain.u8)).toBeNull()
    expect(sniffExtra(plain.u8, 'scan.tif')).toBeNull()

    // TGA: the TGA 2.0 footer, or a plausible header with a TGA name
    const picture = encodeTga(pattern(4, 3))
    expect(sniffExtra(picture)).toBe('tga')
    const old = tga(2, 2, 2, 24, 0, new Array(12).fill(9))
    expect(sniffExtra(old, 'old.TGA')).toBe('tga')
    expect(sniffExtra(old, 'old.vst')).toBe('tga')
    expect(sniffExtra(old)).toBeNull()
    expect(sniffExtra(old, 'old.png')).toBeNull()
    expect(sniffExtra(bytes('garbage of no kind'), 'x.tga')).toBeNull()

    // the formats the browser opens are not ours
    expect(sniffExtra(bytes([0x89], 'PNG\r\n', [0x1a, 10]))).toBeNull()
    expect(sniffExtra(new Uint8Array(jpeg(8, 8, 64)))).toBeNull()
    expect(sniffExtra(new Uint8Array())).toBeNull()
  })

  it('a camera RAW opens as its largest embedded JPEG, turned as the file says', () => {
    const text = (j: { jpeg: Uint8Array } | null) => j && [...j.jpeg]

    // NEF-like: IFD0 thumbnail, a SubIFD with the full-size JPEG strip and one with the
    // lossless raw strip (larger in bytes, not a picture the browser opens), and a preview
    // in the Nikon maker note
    const small = jpeg(160, 120, 200)
    const big = jpeg(1600, 1200, 600)
    const lossless = jpeg(4000, 3000, 900, { sof: 0xc3 })
    const mid = jpeg(640, 480, 300)
    const nef = new Tiff(4096)
    nef.ifd(8, [
      [0x10f, 2, 6, 200],
      [0x112, 3, 1, 6],
      [0x14a, 4, 2, 208],
      [0x201, 4, 1, 1000],
      [0x202, 4, 1, small.length],
      [0x8769, 4, 1, 400],
    ])
    nef.put(200, ascii('NIKON\0'))
    nef.put(208, [...u32(240), ...u32(320)])
    nef.ifd(240, [
      [0x103, 3, 1, 6],
      [0x111, 4, 1, 1300],
      [0x117, 4, 1, big.length],
    ])
    nef.ifd(320, [
      [0x103, 3, 1, 7],
      [0x111, 4, 1, 2000],
      [0x117, 4, 1, lossless.length],
    ])
    nef.ifd(400, [[0x927c, 7, 120, 500]])
    // maker note: "Nikon\0" 2.10, then its own TIFF header; offsets are relative to it
    nef.put(500, [...ascii('Nikon\0'), 2, 0x10, 0, 0, ...ascii('II'), 42, 0, ...u32(8)])
    nef.ifd(518, [[0x11, 13, 1, 40]]) // the preview IFD at maker-note TIFF + 40
    nef.ifd(550, [
      [0x201, 4, 1, 3000 - 510],
      [0x202, 4, 1, mid.length],
    ])
    nef.put(1000, small)
    nef.put(1300, big)
    nef.put(2000, lossless)
    nef.put(3000, mid)
    const fromNef = rawPreview(nef.u8)
    expect(fromNef?.orientation).toBe(6)
    expect(text(fromNef)).toEqual(big)

    // ORF-like: the largest preview is in the Olympus maker note's camera settings
    // (PreviewImageStart / Length, relative to the maker note)
    const preview = jpeg(3200, 2400, 700)
    const orf = new Tiff(2048, ascii('IIRO'))
    orf.ifd(8, [
      [0x112, 3, 1, 8],
      [0x201, 4, 1, 1000],
      [0x202, 4, 1, small.length],
      [0x8769, 4, 1, 100],
    ])
    orf.ifd(100, [[0x927c, 7, 200, 200]])
    orf.put(200, [...ascii('OLYMPUS\0'), ...ascii('II'), 3, 0])
    orf.ifd(212, [[0x2020, 13, 1, 60]])
    orf.ifd(260, [
      [0x101, 4, 1, 1300 - 200],
      [0x102, 4, 1, preview.length],
    ])
    orf.put(1000, small)
    orf.put(1300, preview)
    const fromOrf = rawPreview(orf.u8)
    expect(fromOrf?.orientation).toBe(8)
    expect(text(fromOrf)).toEqual(preview)

    // CR3: THMB in the Canon box, PRVW in its uuid box, the full-size JPEG as track 1; the
    // orientation in CMT1 (a TIFF IFD0)
    const thumb = jpeg(160, 120, 150)
    const prvw = jpeg(1620, 1080, 400)
    const full = jpeg(6000, 4000, 500)
    const canon = [
      0x85, 0xc0, 0xb6, 0x87, 0x82, 0x0f, 0x11, 0xe0, 0x81, 0x11, 0xf4, 0xce, 0x46, 0x2b, 0x6a,
      0x48,
    ]
    const cmt1 = [
      ...ascii('II'),
      42,
      0,
      ...u32(8),
      ...u16(1),
      ...u16(0x112),
      ...u16(3),
      ...u32(1),
      ...u16(3),
      0,
      0,
      ...u32(0),
    ]
    const ftyp = box('ftyp', ascii('crx '), [0, 0, 0, 1], ascii('crx isom'))
    const before = (mdatAt: number) => {
      const stbl = box(
        'stbl',
        box('stsz', [0, 0, 0, 0], be32(0), be32(1), be32(full.length)),
        box('co64', [0, 0, 0, 0], be32(1), be32(0), be32(mdatAt + 8)),
      )
      const moov = box(
        'moov',
        box(
          'uuid',
          canon,
          box('CMT1', cmt1),
          box('THMB', [0, 0, 0, 0], [0, 160, 0, 120], be32(thumb.length), [0, 1, 0, 0], thumb),
        ),
        box('trak', box('mdia', box('minf', stbl))),
      )
      const uuidPrvw = box(
        'uuid',
        new Array(16).fill(0xea),
        new Array(8).fill(0),
        box('PRVW', [0, 0, 0, 0, 0, 1], [6, 0x54, 4, 0x38], [0, 1], be32(prvw.length), prvw),
      )
      return [...ftyp, ...moov, ...uuidPrvw]
    }
    const head = before(before(0).length)
    const cr3 = new Uint8Array([...head, ...box('mdat', full)])
    const fromCr3 = rawPreview(cr3)
    expect(fromCr3?.orientation).toBe(3)
    expect(text(fromCr3)).toEqual(full)
    // without the track, PRVW is the largest
    const noTrack = new Uint8Array([
      ...ftyp,
      ...box(
        'uuid',
        new Array(16).fill(0xea),
        new Array(8).fill(0),
        box('PRVW', [0, 0, 0, 0, 0, 1], [6, 0x54, 4, 0x38], [0, 1], be32(prvw.length), prvw),
      ),
    ])
    expect(text(rawPreview(noTrack))).toEqual(prvw)

    // RAF: the header's JPEG offset and length (big-endian at 84 and 88); the JPEG's own
    // EXIF orientation is the file's, and is set to 1 in the bytes handed back so the
    // picture is not turned twice
    const exif = jpeg(2048, 1536, 400, { orientation: 5 })
    const raf = new Uint8Array(1024)
    raf.set(ascii('FUJIFILMCCD-RAW 0201FF383501'))
    raf.set([...be32(200), ...be32(exif.length)], 84)
    raf.set(exif, 200)
    const fromRaf = rawPreview(raf)
    expect(fromRaf?.orientation).toBe(5)
    expect(fromRaf?.jpeg.length).toBe(exif.length)
    const turned = [...fromRaf!.jpeg].findIndex((_, i, a) => a[i] === 0x01 && a[i + 1] === 0x12)
    expect([...fromRaf!.jpeg.subarray(turned + 8, turned + 10)]).toEqual([0, 1])
    expect(raf[200 + turned + 9]).toBe(5) // the file itself is untouched
  })

  it('a RAW without a preview says so', () => {
    // a DNG with only its lossless raw strip
    const dng = new Tiff(1024)
    dng.ifd(8, [
      [0xc612, 1, 4, 0x00000401],
      [0x103, 3, 1, 7],
      [0x111, 4, 1, 100],
      [0x117, 4, 1, 300],
    ])
    dng.put(100, jpeg(4000, 3000, 300, { sof: 0xc3 }))
    expect(rawPreview(dng.u8)).toBeNull()
    // offsets past the end of the file
    const cut = new Tiff(64)
    cut.ifd(8, [
      [0x201, 4, 1, 5000],
      [0x202, 4, 1, 300],
    ])
    expect(rawPreview(cut.u8)).toBeNull()
    // a RAF whose header names no JPEG, a CR3 with no preview, and no RAW at all
    const raf = new Uint8Array(256)
    raf.set(ascii('FUJIFILMCCD-RAW 0201FF383501'))
    expect(rawPreview(raf)).toBeNull()
    expect(rawPreview(new Uint8Array(box('ftyp', ascii('crx '), [0, 0, 0, 1])))).toBeNull()
    expect(rawPreview(new Uint8Array(ascii('not a raw file at all')))).toBeNull()
    // an IFD that points at itself does not loop
    const loop = new Tiff(64)
    loop.ifd(8, [[0x14a, 4, 1, 8]], 8)
    expect(rawPreview(loop.u8)).toBeNull()
  })

  it('ICO holds PNG pictures at 16, 32, 48 and 256', () => {
    const png = (size: number) =>
      new Uint8Array([0x89, ...ascii('PNG\r\n'), 0x1a, 10, size & 255, size >> 8, 1, 2, 3])
    const pictures = [16, 32, 48, 256].map((size) => ({ size, png: png(size) }))
    const ico = encodeIco(pictures)
    const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength)
    expect([view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true)]).toEqual([
      0, 1, 4,
    ])
    pictures.forEach(({ size, png }, i) => {
      const at = 6 + i * 16
      expect([ico[at], ico[at + 1]]).toEqual([size === 256 ? 0 : size, size === 256 ? 0 : size])
      expect([
        ico[at + 2],
        ico[at + 3],
        view.getUint16(at + 4, true),
        view.getUint16(at + 6, true),
      ]).toEqual([0, 0, 1, 32])
      const length = view.getUint32(at + 8, true)
      const offset = view.getUint32(at + 12, true)
      expect(length).toBe(png.length)
      expect([...ico.subarray(offset, offset + length)]).toEqual([...png])
    })
    expect(ico.length).toBe(6 + 4 * 16 + pictures.reduce((n, p) => n + p.png.length, 0))
  })

  it('BMP is 32-bit BGRA and reads back', () => {
    const p = pattern(5, 3, (x, y) => x * 50 + y)
    const bmp = encodeBmp(p)
    const view = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength)
    // file header, BITMAPV5HEADER
    expect(String.fromCharCode(bmp[0]!, bmp[1]!)).toBe('BM')
    expect(view.getUint32(2, true)).toBe(bmp.length)
    const dataAt = view.getUint32(10, true)
    expect(view.getUint32(14, true)).toBe(124)
    const width = view.getInt32(18, true)
    const height = view.getInt32(22, true)
    expect([width, height]).toEqual([5, 3]) // positive height: bottom-up
    expect([view.getUint16(26, true), view.getUint16(28, true)]).toEqual([1, 32])
    expect(view.getUint32(30, true)).toBe(3) // BI_BITFIELDS: uncompressed, with masks
    const masks = [54, 58, 62, 66].map((at) => view.getUint32(at, true))
    expect(masks).toEqual([0x00ff0000, 0x0000ff00, 0x000000ff, 0xff000000])
    expect(dataAt).toBe(14 + 124)
    expect(bmp.length).toBe(dataAt + 5 * 3 * 4)

    // read back through the masks, bottom row first
    const shift = (mask: number) => Math.log2(mask & -mask)
    const back = blank(width, height)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const v = view.getUint32(dataAt + ((height - 1 - y) * width + x) * 4, true)
        back.data.set(
          masks.map((m) => (v & m) >>> shift(m)),
          (y * width + x) * 4,
        )
      }
    expect([...back.data]).toEqual([...p.data])
  })
})
