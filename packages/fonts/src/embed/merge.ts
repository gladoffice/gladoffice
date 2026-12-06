// SPDX-License-Identifier: Apache-2.0
import { characterMap, table } from '../sfnt'

/**
 * The slice merger (docs/spec/font-embedding.md, section 4): TrueType (glyf) subsets cut
 * from the unicode-range slices of one hosted font, pinned to one instance, become one
 * face. The first slice gives every table; the others' glyphs are appended (composite
 * references renumbered) with their advances, one cmap maps every character, and maxp,
 * hhea, head, OS/2 and post follow. GSUB, GPOS and GDEF stay those of the first slice,
 * whose glyph ids do not move.
 */

/**
 * Tables that count glyphs or vary them: they cannot follow the appended glyphs, and a
 * static face for Word and PowerPoint carries none of them (office-face.ts).
 */
export const DROPPED: ReadonlySet<string> = new Set([
  'hdmx',
  'LTSH',
  'VDMX',
  'DSIG',
  'vhea',
  'vmtx',
  'VORG',
  'fvar',
  'avar',
  'gvar',
  'cvar',
  'HVAR',
  'VVAR',
  'MVAR',
  'STAT',
])
/** Tables written here, not copied from the first slice. */
const WRITTEN = new Set(['glyf', 'loca', 'hmtx', 'hhea', 'maxp', 'head', 'cmap', 'post', 'OS/2'])

interface Slice {
  bytes: Uint8Array
  v: DataView
  at(tag: string): { at: number; length: number }
  has(tag: string): boolean
  glyphs: number
}

function open(bytes: Uint8Array): Slice {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const at = (tag: string) => {
    const t = table(bytes, 0, tag)
    if (!t) throw new Error(`mergeSlices: no ${tag} table`)
    return t
  }
  if (!table(bytes, 0, 'glyf')) throw new Error('mergeSlices: only glyf outlines can be merged')
  return {
    bytes,
    v,
    at,
    has: (tag) => !!table(bytes, 0, tag),
    glyphs: v.getUint16(at('maxp').at + 4),
  }
}

interface Glyph {
  data: Uint8Array
  advance: number
  lsb: number
}

/** Glyph `gid` of a slice, its components renumbered by `map`. */
function glyphOf(s: Slice, gid: number, map: (gid: number) => number): Glyph {
  const { v } = s
  const long = v.getInt16(s.at('head').at + 50) === 1
  const loca = s.at('loca').at
  const offset = (i: number) => (long ? v.getUint32(loca + i * 4) : v.getUint16(loca + i * 2) * 2)
  const start = offset(gid)
  const end = offset(gid + 1)
  const glyf = s.at('glyf').at
  const data = s.bytes.slice(glyf + start, glyf + Math.max(start, end))
  if (data.length >= 10 && new DataView(data.buffer).getInt16(0) < 0) {
    // a composite: flags, glyph index, then arguments and transform by the flags
    const d = new DataView(data.buffer)
    let p = 10
    for (;;) {
      const flags = d.getUint16(p)
      d.setUint16(p + 2, map(d.getUint16(p + 2)))
      p += 4 + (flags & 0x0001 ? 4 : 2)
      if (flags & 0x0008) p += 2
      else if (flags & 0x0040) p += 4
      else if (flags & 0x0080) p += 8
      if (!(flags & 0x0020)) break
    }
  }
  const hhea = s.at('hhea').at
  const metrics = v.getUint16(hhea + 34)
  const hmtx = s.at('hmtx').at
  const advance = v.getUint16(hmtx + 4 * Math.min(gid, metrics - 1))
  const lsb =
    gid < metrics
      ? v.getInt16(hmtx + 4 * gid + 2)
      : v.getInt16(hmtx + 4 * metrics + 2 * (gid - metrics))
  return { data, advance, lsb }
}

/** A cmap with a format 4 subtable (BMP) and, when needed, a format 12 one. */
function writeCmap(map: Map<number, number>): Uint8Array {
  const codes = [...map.keys()].sort((a, b) => a - b)
  // format 4: runs of consecutive code points with one glyph delta
  const segments: [start: number, end: number, delta: number][] = []
  for (const code of codes) {
    if (code > 0xfffe) break
    const delta = (map.get(code)! - code) & 0xffff
    const last = segments[segments.length - 1]
    if (last && last[1] === code - 1 && last[2] === delta) last[1] = code
    else segments.push([code, code, delta])
  }
  // the subtable's length is 16 bits: keep what fits, format 12 then carries the rest
  const fit = Math.min(segments.length, Math.floor((0xffff - 16) / 8) - 1)
  const truncated = fit < segments.length
  const bmp = segments.slice(0, fit)
  bmp.push([0xffff, 0xffff, 1])
  const n = bmp.length
  const f4 = new DataView(new ArrayBuffer(16 + n * 8))
  f4.setUint16(0, 4)
  f4.setUint16(2, f4.byteLength)
  f4.setUint16(6, n * 2)
  const log = Math.floor(Math.log2(n))
  f4.setUint16(8, 2 * 2 ** log)
  f4.setUint16(10, log)
  f4.setUint16(12, 2 * n - 2 * 2 ** log)
  bmp.forEach(([start, end, delta], i) => {
    f4.setUint16(14 + i * 2, end)
    f4.setUint16(16 + n * 2 + i * 2, start)
    f4.setUint16(16 + n * 4 + i * 2, delta)
    // idRangeOffset stays 0
  })
  const full = truncated || codes[codes.length - 1]! > 0xffff
  let f12: DataView | null = null
  if (full) {
    const groups: [number, number, number][] = []
    for (const code of codes) {
      const glyph = map.get(code)!
      const last = groups[groups.length - 1]
      if (last && last[1] === code - 1 && last[2] + code - last[0] === glyph) last[1] = code
      else groups.push([code, code, glyph])
    }
    f12 = new DataView(new ArrayBuffer(16 + groups.length * 12))
    f12.setUint16(0, 12)
    f12.setUint32(4, f12.byteLength)
    f12.setUint32(12, groups.length)
    groups.forEach(([start, end, glyph], i) => {
      f12!.setUint32(16 + i * 12, start)
      f12!.setUint32(20 + i * 12, end)
      f12!.setUint32(24 + i * 12, glyph)
    })
  }
  const records = f12 ? 2 : 1
  const header = 4 + records * 8
  const out = new Uint8Array(header + f4.byteLength + (f12?.byteLength ?? 0))
  const h = new DataView(out.buffer)
  h.setUint16(2, records)
  h.setUint16(4, 3)
  h.setUint16(6, 1)
  h.setUint32(8, header)
  out.set(new Uint8Array(f4.buffer), header)
  if (f12) {
    h.setUint16(12, 3)
    h.setUint16(14, 10)
    h.setUint32(16, header + f4.byteLength)
    out.set(new Uint8Array(f12.buffer), header + f4.byteLength)
  }
  return out
}

const checksum = (data: Uint8Array): number => {
  const padded = new Uint8Array((data.length + 3) & ~3)
  padded.set(data)
  const v = new DataView(padded.buffer)
  let sum = 0
  for (let i = 0; i < padded.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0
  return sum
}

/**
 * A single-face sfnt of these tables, with its directory and checksums; `head` comes with a
 * zero checkSumAdjustment.
 */
export function writeSfnt(version: number, tables: Map<string, Uint8Array>): Uint8Array {
  const tags = [...tables.keys()].sort()
  const n = tags.length
  let size = 12 + n * 16
  const offsets = tags.map((tag) => {
    const at = size
    size += (tables.get(tag)!.length + 3) & ~3
    return at
  })
  const out = new Uint8Array(size)
  const v = new DataView(out.buffer)
  v.setUint32(0, version)
  v.setUint16(4, n)
  const log = Math.floor(Math.log2(n))
  v.setUint16(6, 16 * 2 ** log)
  v.setUint16(8, log)
  v.setUint16(10, n * 16 - 16 * 2 ** log)
  let headAt = -1
  tags.forEach((tag, i) => {
    const data = tables.get(tag)!
    const entry = 12 + i * 16
    for (let c = 0; c < 4; c++) out[entry + c] = tag.charCodeAt(c)
    v.setUint32(entry + 4, checksum(data))
    v.setUint32(entry + 8, offsets[i]!)
    v.setUint32(entry + 12, data.length)
    out.set(data, offsets[i]!)
    if (tag === 'head') headAt = offsets[i]!
  })
  v.setUint32(headAt + 8, (0xb1b0afba - checksum(out)) >>> 0)
  return out
}

/**
 * One face from slices of one font (each a TrueType subset of the same instance). The
 * first slice's mapping wins for a character several slices map.
 */
export function mergeSlices(slices: readonly Uint8Array[]): Uint8Array {
  if (slices.length === 0) throw new Error('mergeSlices: no slices')
  if (slices.length === 1) return slices[0]!
  const fonts = slices.map(open)
  const first = fonts[0]!
  const glyphs: Glyph[] = []
  const cmap = new Map<number, number>()
  for (const [i, font] of fonts.entries()) {
    // glyph 0 (.notdef) is the first slice's; the others' glyphs follow in their order
    const base = glyphs.length - 1
    const map = (gid: number) => (i === 0 || gid === 0 ? gid : base + gid)
    for (let gid = i === 0 ? 0 : 1; gid < font.glyphs; gid++) glyphs.push(glyphOf(font, gid, map))
    for (const [code, gid] of characterMap(font.bytes))
      if (!cmap.has(code)) cmap.set(code, map(gid))
  }
  if (glyphs.length > 0xffff) throw new Error('mergeSlices: more than 65535 glyphs')

  const copy = (tag: string) => {
    const t = first.at(tag)
    return first.bytes.slice(t.at, t.at + t.length)
  }
  const out = new Map<string, Uint8Array>()
  for (let i = 0; i < first.v.getUint16(4); i++) {
    const entry = 12 + i * 16
    const tag = String.fromCharCode(...first.bytes.subarray(entry, entry + 4))
    if (!DROPPED.has(tag) && !WRITTEN.has(tag)) out.set(tag, copy(tag))
  }

  // glyf and a long loca, each glyph on a four-byte boundary
  const glyfSize = glyphs.reduce((sum, g) => sum + ((g.data.length + 3) & ~3), 0)
  const glyf = new Uint8Array(glyfSize)
  const loca = new DataView(new ArrayBuffer((glyphs.length + 1) * 4))
  let at = 0
  glyphs.forEach((g, i) => {
    loca.setUint32(i * 4, at)
    glyf.set(g.data, at)
    at += (g.data.length + 3) & ~3
  })
  loca.setUint32(glyphs.length * 4, at)
  out.set('glyf', glyf)
  out.set('loca', new Uint8Array(loca.buffer))

  // every glyph a full metric; hhea's extremes from the glyphs that have outlines
  const hmtx = new DataView(new ArrayBuffer(glyphs.length * 4))
  let maxAdvance = 0
  let minLsb = 0x7fff
  let minRsb = 0x7fff
  let maxExtent = -0x8000
  let [xMin, yMin, xMax, yMax] = [0x7fff, 0x7fff, -0x8000, -0x8000]
  glyphs.forEach((g, i) => {
    hmtx.setUint16(i * 4, g.advance)
    hmtx.setInt16(i * 4 + 2, g.lsb)
    maxAdvance = Math.max(maxAdvance, g.advance)
    if (g.data.length < 10) return
    const d = new DataView(g.data.buffer)
    const [x0, y0, x1, y1] = [d.getInt16(2), d.getInt16(4), d.getInt16(6), d.getInt16(8)]
    ;[xMin, yMin, xMax, yMax] = [
      Math.min(xMin, x0),
      Math.min(yMin, y0),
      Math.max(xMax, x1),
      Math.max(yMax, y1),
    ]
    minLsb = Math.min(minLsb, g.lsb)
    minRsb = Math.min(minRsb, g.advance - g.lsb - (x1 - x0))
    maxExtent = Math.max(maxExtent, g.lsb + (x1 - x0))
  })
  out.set('hmtx', new Uint8Array(hmtx.buffer))
  const hhea = copy('hhea')
  const hv = new DataView(hhea.buffer)
  hv.setUint16(10, maxAdvance)
  if (maxExtent > -0x8000) {
    hv.setInt16(12, minLsb)
    hv.setInt16(14, minRsb)
    hv.setInt16(16, maxExtent)
  }
  hv.setUint16(34, glyphs.length)
  out.set('hhea', hhea)

  // maxp: the glyph count and, for TrueType's version 1.0, each limit's largest value
  const maxp = copy('maxp')
  const mv = new DataView(maxp.buffer)
  mv.setUint16(4, glyphs.length)
  if (maxp.length >= 32)
    for (let field = 6; field < 32; field += 2)
      for (const font of fonts) {
        const t = font.at('maxp')
        if (t.length >= 32)
          mv.setUint16(field, Math.max(mv.getUint16(field), font.v.getUint16(t.at + field)))
      }
  out.set('maxp', maxp)

  const head = copy('head')
  const headView = new DataView(head.buffer)
  headView.setUint32(8, 0)
  if (xMax >= xMin) {
    headView.setInt16(36, xMin)
    headView.setInt16(38, yMin)
    headView.setInt16(40, xMax)
    headView.setInt16(42, yMax)
  }
  headView.setInt16(50, 1)
  out.set('head', head)

  out.set('cmap', writeCmap(cmap))

  // post format 3: no glyph names to keep in step
  const post = copy('post').slice(0, 32)
  new DataView(post.buffer).setUint32(0, 0x00030000)
  out.set('post', post)

  if (first.has('OS/2')) {
    const os2 = copy('OS/2')
    const ov = new DataView(os2.buffer)
    if (os2.length >= 68 && cmap.size) {
      let [low, high] = [0x10ffff, 0]
      for (const code of cmap.keys()) [low, high] = [Math.min(low, code), Math.max(high, code)]
      ov.setUint16(64, Math.min(0xffff, low))
      ov.setUint16(66, Math.min(0xffff, high))
    }
    // the Unicode ranges (offset 42) and, from version 1, code page ranges (78) of every slice
    for (const font of fonts.slice(1)) {
      if (!font.has('OS/2')) continue
      const t = font.at('OS/2')
      const fields = [
        ...(os2.length >= 58 && t.length >= 58 ? [42, 46, 50, 54] : []),
        ...(os2.length >= 86 && t.length >= 86 ? [78, 82] : []),
      ]
      for (const field of fields)
        ov.setUint32(field, (ov.getUint32(field) | font.v.getUint32(t.at + field)) >>> 0)
    }
    out.set('OS/2', os2)
  }
  return writeSfnt(first.v.getUint32(0), out)
}
