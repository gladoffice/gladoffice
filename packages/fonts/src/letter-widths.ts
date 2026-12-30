// SPDX-License-Identifier: Apache-2.0
import { characterMap, sfntChecksum, table } from './sfnt'

/**
 * A TrueType face with the letters of another one's widths (docs/spec/docs-word-fidelity.md,
 * 19): each letter is drawn wider or narrower, never higher.
 */

/** tables that repeat advances for single sizes, and win over hmtx there */
const STALE = new Set(['hdmx', 'LTSH', 'VDMX', 'DSIG'])

const pad4 = (n: number) => (n + 3) & ~3
const dataView = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

/** One glyph's outline drawn `k` times as wide. */
function widened(glyph: Uint8Array, k: number): Uint8Array {
  if (glyph.length < 10) return glyph
  const copy = new Uint8Array(glyph)
  const v = dataView(copy)
  const scaleAt = (at: number) => v.setInt16(at, Math.round(v.getInt16(at) * k))
  scaleAt(2)
  scaleAt(6)
  const contours = v.getInt16(0)
  if (contours < 0) {
    // a composite: its parts are widened as glyphs of their own, here only their places
    for (let at = 10, flags = 0x20; flags & 0x20;) {
      flags = v.getUint16(at)
      const words = flags & 1
      if (flags & 2) {
        if (words) scaleAt(at + 4)
        else v.setInt8(at + 4, Math.max(-128, Math.min(127, Math.round(v.getInt8(at + 4) * k))))
      }
      at += words ? 8 : 6
      at += flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0
    }
    return copy
  }
  const ends = 10 + contours * 2
  const points = contours ? v.getUint16(ends - 2) + 1 : 0
  let at = ends + 2 + v.getUint16(ends)
  const flags: number[] = []
  while (flags.length < points) {
    const flag = copy[at++]!
    flags.push(flag)
    if (flag & 8) for (let n = copy[at++]!; n > 0; n--) flags.push(flag)
  }
  const xs = flags.map((flag) => {
    if (flag & 2) return flag & 16 ? copy[at++]! : -copy[at++]!
    if (flag & 16) return 0
    at += 2
    return v.getInt16(at - 2)
  })
  const ys = copy.subarray(at)
  // no instructions, which would pull the stems back to the old outline; every x in 16 bits
  const out = new Uint8Array(ends + 2 + points * 3 + ys.length)
  out.set(copy.subarray(0, ends))
  out.set(
    flags.map((flag) => flag & ~(2 | 8 | 16)),
    ends + 2,
  )
  const w = dataView(out)
  let from = 0
  let to = 0
  xs.forEach((dx, i) => {
    from += dx
    const x = Math.round(from * k)
    w.setInt16(ends + 2 + points + i * 2, x - to)
    to = x
  })
  out.set(ys, ends + 2 + points * 3)
  return out
}

/**
 * `bytes` drawn `scale` times as large, the characters of `widths` (and the accented letters
 * made of them) as wide as it says, in em. Null when the face is not a plain TrueType one.
 */
export function withLetterWidths(
  bytes: Uint8Array,
  scale: number,
  widths: Readonly<Record<string, number>>,
): Uint8Array | null {
  const tables = new Map<string, Uint8Array>()
  const count = dataView(bytes).getUint16(4)
  for (let i = 0; i < count; i++) {
    const tag = String.fromCharCode(...bytes.subarray(12 + i * 16, 16 + i * 16))
    const place = table(bytes, 0, tag)!
    if (!STALE.has(tag)) tables.set(tag, bytes.slice(place.at, place.at + place.length))
  }
  const [head, hhea, hmtx, loca, glyf] = ['head', 'hhea', 'hmtx', 'loca', 'glyf'].map((t) =>
    tables.get(t),
  )
  if (!head || !hhea || !hmtx || !loca || !glyf) return null
  const long = dataView(head).getInt16(50) === 1
  const unitsPerEm = Math.round(dataView(head).getUint16(18) / scale)
  dataView(head).setUint16(18, unitsPerEm)

  const metrics = dataView(hmtx)
  const measured = dataView(hhea).getUint16(34)
  const factors = new Map<number, number>()
  for (const [code, glyph] of characterMap(bytes)) {
    const char = String.fromCodePoint(code)
    // ı and ȷ are drawn under the accents of i and j
    const base = char === 'ı' ? 'i' : char === 'ȷ' ? 'j' : char.normalize('NFD')[0]!
    const plain = /^[\u00c0-\u024f\u1e00-\u1eff]$/.test(char) ? base : char
    const width = widths[plain]
    if (width === undefined || glyph >= measured || factors.has(glyph)) continue
    const advance = metrics.getUint16(glyph * 4)
    if (!advance) continue
    factors.set(glyph, (width * unitsPerEm) / advance)
  }
  for (const [glyph, k] of factors) {
    metrics.setUint16(glyph * 4, Math.round(metrics.getUint16(glyph * 4) * k))
    metrics.setInt16(glyph * 4 + 2, Math.round(metrics.getInt16(glyph * 4 + 2) * k))
  }

  const places = dataView(loca)
  const place = (i: number) => (long ? places.getUint32(i * 4) : places.getUint16(i * 2) * 2)
  const glyphs = loca.length / (long ? 4 : 2) - 1
  const drawn: Uint8Array[] = []
  const starts = new Uint8Array((glyphs + 1) * 4)
  let size = 0
  for (let i = 0; i < glyphs; i++) {
    const glyph = glyf.subarray(place(i), place(i + 1))
    const k = factors.get(i)
    const next = k ? widened(glyph, k) : glyph
    dataView(starts).setUint32(i * 4, size)
    drawn.push(next)
    size += pad4(next.length)
  }
  dataView(starts).setUint32(glyphs * 4, size)
  const outlines = new Uint8Array(size)
  size = 0
  for (const glyph of drawn) {
    outlines.set(glyph, size)
    size += pad4(glyph.length)
  }
  tables.set('glyf', outlines)
  tables.set('loca', starts)
  dataView(head).setInt16(50, 1)
  return sfnt(bytes.subarray(0, 4), tables)
}

/** A font file of its tables, in the order given (the directory lists them by tag). */
function sfnt(version: Uint8Array, tables: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const tags = [...tables.keys()].sort()
  const start = 12 + tags.length * 16
  const out = new Uint8Array(start + tags.reduce((n, t) => n + pad4(tables.get(t)!.length), 0))
  const v = dataView(out)
  out.set(version)
  v.setUint16(4, tags.length)
  const power = 2 ** Math.floor(Math.log2(tags.length))
  v.setUint16(6, power * 16)
  v.setUint16(8, Math.log2(power))
  v.setUint16(10, (tags.length - power) * 16)
  let at = start
  tags.forEach((tag, i) => {
    const data = tables.get(tag)!
    const entry = 12 + i * 16
    for (let c = 0; c < 4; c++) out[entry + c] = tag.charCodeAt(c)
    v.setUint32(entry + 4, sfntChecksum(data))
    v.setUint32(entry + 8, at)
    v.setUint32(entry + 12, data.length)
    out.set(data, at)
    at += pad4(data.length)
  })
  return out
}
