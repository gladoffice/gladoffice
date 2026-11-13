// SPDX-License-Identifier: Apache-2.0

/**
 * WOFF2 to TrueType/OpenType (docs/spec/fonts.md, The package), in plain JavaScript: the
 * page's CSP (`script-src 'self' 'wasm-unsafe-eval'`) forbids the `new Function` that
 * Emscripten's embind glue runs, so a WebAssembly build of Google's woff2 cannot load in
 * the app. The Brotli decoding and the table directory come from @pdf-lib/fontkit's WOFF2
 * reader (the PDF writers load it anyway); this module rebuilds the `glyf` and `loca`
 * tables WOFF2 transforms, as the WOFF2 specification (section 5.1) describes. The
 * `hmtx` transform and collections are not read: no GladOffice font uses them.
 */

interface Woff2Entry {
  tag: string
  offset: number
  length: number
  transformVersion: number
  transformed: boolean
  transformLength?: number
}

/** fontkit's WOFF2Font: private members, stable in the frozen @pdf-lib/fontkit 1.x */
interface Woff2Font {
  directory: { flavor: number; tables: Record<string, Woff2Entry> }
  stream: { buffer: Uint8Array }
  _decompress(): void
}

const TTCF = 0x74746366
/** the tables a WOFF2 may state in all: far past any real font (security review 2026-11-13) */
const MAX_TABLES = 256 * 1024 * 1024

/** A reader over a byte range. */
class Reader {
  private view: DataView
  constructor(
    private bytes: Uint8Array,
    public pos = 0,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  u8() {
    return this.view.getUint8(this.pos++)
  }
  u16() {
    const v = this.view.getUint16(this.pos)
    this.pos += 2
    return v
  }
  i16() {
    const v = this.view.getInt16(this.pos)
    this.pos += 2
    return v
  }
  u32() {
    const v = this.view.getUint32(this.pos)
    this.pos += 4
    return v
  }
  /** the bytes read since `start` */
  since(start: number) {
    return this.bytes.subarray(start, this.pos)
  }
  take(length: number) {
    const out = this.bytes.subarray(this.pos, this.pos + length)
    if (out.length !== length) throw new Error('WOFF2: truncated')
    this.pos += length
    return out
  }
  /** 255UInt16 (WOFF2 6.1.1) */
  u255() {
    const code = this.u8()
    if (code === 253) return this.u16()
    if (code === 255) return this.u8() + 253
    if (code === 254) return this.u8() + 506
    return code
  }
}

/** A growing big-endian buffer. */
class Writer {
  private out = new Uint8Array(1024)
  private view = new DataView(this.out.buffer)
  length = 0
  private room(n: number) {
    if (this.length + n <= this.out.length) return
    const next = new Uint8Array(Math.max(this.out.length * 2, this.length + n))
    next.set(this.out)
    this.out = next
    this.view = new DataView(next.buffer)
  }
  u16(v: number) {
    this.room(2)
    this.view.setUint16(this.length, v)
    this.length += 2
  }
  i16(v: number) {
    this.room(2)
    this.view.setInt16(this.length, v)
    this.length += 2
  }
  u32(v: number) {
    this.room(4)
    this.view.setUint32(this.length, v)
    this.length += 4
  }
  bytes(b: Uint8Array) {
    this.room(b.length)
    this.out.set(b, this.length)
    this.length += b.length
  }
  pad(to: number) {
    while (this.length % to) {
      this.room(1)
      this.out[this.length++] = 0
    }
  }
  done() {
    return this.out.slice(0, this.length)
  }
}

const withSign = (flag: number, value: number) => (flag & 1 ? value : -value)

/** One point's delta from the flag and glyph streams (WOFF2 5.2, triplet encoding). */
function triplet(flag: number, glyphs: Reader): [number, number] {
  if (flag < 10) return [0, withSign(flag, ((flag & 14) << 7) + glyphs.u8())]
  if (flag < 20) return [withSign(flag, (((flag - 10) & 14) << 7) + glyphs.u8()), 0]
  if (flag < 84) {
    const b0 = flag - 20
    const b1 = glyphs.u8()
    return [
      withSign(flag, 1 + (b0 & 0x30) + (b1 >> 4)),
      withSign(flag >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f)),
    ]
  }
  if (flag < 120) {
    const b0 = flag - 84
    const dx = withSign(flag, 1 + (Math.floor(b0 / 12) << 8) + glyphs.u8())
    return [dx, withSign(flag >> 1, 1 + (((b0 % 12) >> 2) << 8) + glyphs.u8())]
  }
  if (flag < 124) {
    const b1 = glyphs.u8()
    const b2 = glyphs.u8()
    return [
      withSign(flag, (b1 << 4) + (b2 >> 4)),
      withSign(flag >> 1, ((b2 & 0x0f) << 8) + glyphs.u8()),
    ]
  }
  const dx = withSign(flag, glyphs.u16())
  return [dx, withSign(flag >> 1, glyphs.u16())]
}

const ARG_WORDS = 0x0001
const HAVE_SCALE = 0x0008
const MORE_COMPONENTS = 0x0020
const HAVE_XY_SCALE = 0x0040
const HAVE_2X2 = 0x0080
const HAVE_INSTRUCTIONS = 0x0100

/** The transformed `glyf` table back to `glyf` and `loca`. */
function rebuildGlyf(data: Uint8Array): {
  glyf: Uint8Array
  loca: Uint8Array
  indexFormat: number
} {
  const head = new Reader(data)
  head.u16() // reserved
  head.u16() // optionFlags (an overlap bitmap may follow the streams: not needed)
  const numGlyphs = head.u16()
  let indexFormat = head.u16()
  const sizes = Array.from({ length: 7 }, () => head.u32())
  const streams = sizes.map((size) => new Reader(head.take(size)))
  const [nContours, nPoints, flags, glyphs, composites, bboxes, instructions] = streams as [
    Reader,
    Reader,
    Reader,
    Reader,
    Reader,
    Reader,
    Reader,
  ]
  const bitmap = bboxes.take(((numGlyphs + 31) >> 5) * 4)
  const hasBox = (i: number) => (bitmap[i >> 3]! & (0x80 >> (i & 7))) !== 0

  const glyf = new Writer()
  const offsets: number[] = []
  for (let i = 0; i < numGlyphs; i++) {
    offsets.push(glyf.length)
    const contours = nContours.i16()
    if (contours === 0) continue
    const box: [number, number, number, number] | null = hasBox(i)
      ? [bboxes.i16(), bboxes.i16(), bboxes.i16(), bboxes.i16()]
      : null
    if (contours > 0) {
      const ends: number[] = []
      let total = 0
      for (let c = 0; c < contours; c++) ends.push((total += nPoints.u255()) - 1)
      const xs: number[] = []
      const ys: number[] = []
      const on: boolean[] = []
      let x = 0
      let y = 0
      for (let p = 0; p < total; p++) {
        const flag = flags.u8()
        const [dx, dy] = triplet(flag & 0x7f, glyphs)
        xs.push((x += dx))
        ys.push((y += dy))
        on.push(!(flag >> 7))
      }
      const code = instructions.take(glyphs.u255())
      const [x0, y0, x1, y1] = box ?? [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
      ]
      glyf.i16(contours)
      for (const v of [x0, y0, x1, y1]) glyf.i16(v)
      for (const end of ends) glyf.u16(end)
      glyf.u16(code.length)
      glyf.bytes(code)
      // one flag per point, every coordinate a 16-bit delta: valid, if not the smallest
      glyf.bytes(Uint8Array.from(on, (o) => (o ? 1 : 0)))
      for (let p = 0; p < total; p++) glyf.i16(xs[p]! - (p ? xs[p - 1]! : 0))
      for (let p = 0; p < total; p++) glyf.i16(ys[p]! - (p ? ys[p - 1]! : 0))
    } else {
      if (!box) throw new Error('WOFF2: a composite glyph without a bounding box')
      // the component records are in TrueType's own layout
      const start = composites.pos
      let flag: number
      let instructed = false
      do {
        flag = composites.u16()
        composites.u16() // glyph index
        composites.take(flag & ARG_WORDS ? 4 : 2)
        composites.take(flag & HAVE_SCALE ? 2 : flag & HAVE_XY_SCALE ? 4 : flag & HAVE_2X2 ? 8 : 0)
        instructed ||= (flag & HAVE_INSTRUCTIONS) !== 0
      } while (flag & MORE_COMPONENTS)
      const records = composites.since(start)
      glyf.i16(contours)
      for (const v of box) glyf.i16(v)
      glyf.bytes(records)
      if (instructed) {
        const code = instructions.take(glyphs.u255())
        glyf.u16(code.length)
        glyf.bytes(code)
      }
    }
    glyf.pad(4)
  }
  offsets.push(glyf.length)
  // Our uncompressed point encoding can outgrow the original short loca offsets.
  // Short offsets store half the byte offset in a uint16; use long offsets then.
  if (glyf.length > 0x1fffe) indexFormat = 1
  const loca = new Writer()
  for (const offset of offsets) {
    if (indexFormat) loca.u32(offset)
    else loca.u16(offset / 2)
  }
  return { glyf: glyf.done(), loca: loca.done(), indexFormat }
}

function checksum(table: Uint8Array): number {
  const padded = new Uint8Array((table.length + 3) & ~3)
  padded.set(table)
  const view = new DataView(padded.buffer)
  let sum = 0
  for (let i = 0; i < padded.length; i += 4) sum = (sum + view.getUint32(i)) >>> 0
  return sum
}

/** An sfnt file of these tables. */
function sfnt(flavor: number, tables: Map<string, Uint8Array>): Uint8Array {
  const tags = [...tables.keys()].sort()
  const n = tags.length
  const pow = 2 ** Math.floor(Math.log2(n))
  const out = new Writer()
  out.u32(flavor)
  out.u16(n)
  out.u16(pow * 16)
  out.u16(Math.log2(pow))
  out.u16(n * 16 - pow * 16)
  let offset = 12 + n * 16
  for (const tag of tags) {
    const table = tables.get(tag)!
    for (let i = 0; i < 4; i++) out.bytes(Uint8Array.of(tag.charCodeAt(i)))
    out.u32(checksum(table))
    out.u32(offset)
    out.u32(table.length)
    offset += (table.length + 3) & ~3
  }
  for (const tag of tags) {
    out.bytes(tables.get(tag)!)
    out.pad(4)
  }
  return out.done()
}

/** A WOFF2 font as a TrueType or OpenType file. Throws on a file it cannot read. */
/** The first four bytes of a TrueType or OpenType file. */
const SFNT = new Set([0x00010000, 0x74727565 /* true */, 0x4f54544f /* OTTO */])

/**
 * A WOFF2 font as a TrueType or OpenType file; a file that already is one (some GladOffice
 * font files are) as it is. Throws on a file it cannot read.
 */
export async function woff2ToSfnt(woff2: Uint8Array): Promise<Uint8Array> {
  if (woff2.length >= 4 && SFNT.has(new Reader(woff2).u32())) return woff2
  // loaded on first use, with the PDF writers' own fontkit
  const { loadFontkit } = await import('@gladoffice/pdf-text')
  return woff2ToSfntWith(await loadFontkit(), woff2)
}

/** `woff2ToSfnt` with a fontkit the caller has loaded (the CLI's text measure). */
export function woff2ToSfntWith(
  fontkit: { create(bytes: Uint8Array): unknown },
  woff2: Uint8Array,
): Uint8Array {
  if (woff2.length >= 4 && SFNT.has(new Reader(woff2).u32())) return woff2
  const font = fontkit.create(woff2) as unknown as Woff2Font
  if (typeof font._decompress !== 'function') throw new Error('not a WOFF2 font')
  if (font.directory.flavor === TTCF) throw new Error('WOFF2 collections are not read')
  // fontkit's brotli decoder allocates the tables' stated total before it decodes a byte
  let stated = 0
  for (const e of Object.values(font.directory.tables)) stated += e.transformLength ?? e.length
  if (stated > MAX_TABLES) throw new Error('the WOFF2 font is too large to read')
  font._decompress()
  const data = font.stream.buffer
  const entries = Object.values(font.directory.tables)
  const raw = (e: Woff2Entry) => data.subarray(e.offset, e.offset + (e.transformLength ?? e.length))
  const tables = new Map<string, Uint8Array>()
  let indexFormat: number | undefined
  for (const e of entries) {
    if (!e.transformed) tables.set(e.tag, raw(e))
    else if (e.tag === 'glyf') {
      const rebuilt = rebuildGlyf(raw(e))
      tables.set('glyf', rebuilt.glyf)
      tables.set('loca', rebuilt.loca)
      indexFormat = rebuilt.indexFormat
    } else if (e.tag !== 'loca') {
      // no GladOffice font uses the hmtx transform (a test checks every file)
      throw new Error(`WOFF2: the ${e.tag} transform is not read`)
    }
  }
  if (indexFormat !== undefined) {
    const head = tables.get('head')!.slice()
    new DataView(head.buffer, head.byteOffset, head.byteLength).setInt16(50, indexFormat)
    tables.set('head', head)
  }
  return sfnt(font.directory.flavor, tables)
}
