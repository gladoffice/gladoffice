// SPDX-License-Identifier: Apache-2.0
/**
 * Our own small sfnt reader (docs/spec/viewers.md, Font): the table directory and the
 * tables the viewer shows: `name`, `head`, `maxp`, `cmap` (formats 4 and 12) and `fvar`.
 * Also writes an sfnt back from its tables (a WOFF unwrapped). DOM-free.
 */

export class FontError extends Error {
  constructor(readonly reason: 'unknown' | 'corrupt') {
    super(`font: ${reason}`)
  }
}

const SFNT = new Set([0x00010000, 0x74727565 /* true */, 0x4f54544f /* OTTO */])
export const tagOf = (view: DataView, at: number) =>
  String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3),
  )

/** `collection`: a TrueType/OpenType collection (`.ttc`, `.otc`) of several faces */
export type FontFormat = 'sfnt' | 'woff' | 'woff2' | 'collection'

/** what the first bytes say the file is */
export function formatOf(bytes: Uint8Array): FontFormat {
  if (bytes.length < 12) throw new FontError('unknown')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const magic = view.getUint32(0)
  if (SFNT.has(magic)) return 'sfnt'
  const tag = tagOf(view, 0)
  if (tag === 'wOFF') return 'woff'
  if (tag === 'wOF2') return 'woff2'
  if (tag === 'ttcf') return 'collection'
  throw new FontError('unknown')
}

/** the font's tables by tag, as views into `sfnt` */
export function tables(sfnt: Uint8Array): Map<string, Uint8Array> {
  if (formatOf(sfnt) !== 'sfnt') throw new FontError('unknown')
  return directoryAt(sfnt, 0)
}

/** the tables of the table directory at `start` (offsets count from the file's start) */
function directoryAt(sfnt: Uint8Array, start: number): Map<string, Uint8Array> {
  const view = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength)
  if (start + 12 > sfnt.length) throw new FontError('corrupt')
  const count = view.getUint16(start + 4)
  const out = new Map<string, Uint8Array>()
  for (let i = 0; i < count; i++) {
    const at = start + 12 + i * 16
    if (at + 16 > sfnt.length) throw new FontError('corrupt')
    const offset = view.getUint32(at + 8)
    const length = view.getUint32(at + 12)
    if (offset + length > sfnt.length) throw new FontError('corrupt')
    out.set(tagOf(view, at), sfnt.subarray(offset, offset + length))
  }
  return out
}

/** how many faces a collection holds */
export function collectionCount(ttc: Uint8Array): number {
  if (formatOf(ttc) !== 'collection' || ttc.length < 12) throw new FontError('corrupt')
  const count = new DataView(ttc.buffer, ttc.byteOffset, ttc.byteLength).getUint32(8)
  if (count < 1 || 12 + 4 * count > ttc.length) throw new FontError('corrupt')
  return count
}

/** one face of a collection written out as a font of its own (its tables are shared, so copied) */
export function collectionFace(ttc: Uint8Array, index: number): Uint8Array {
  const view = new DataView(ttc.buffer, ttc.byteOffset, ttc.byteLength)
  if (index >= collectionCount(ttc)) throw new FontError('corrupt')
  const start = view.getUint32(12 + 4 * index)
  if (start + 12 > ttc.length) throw new FontError('corrupt')
  return writeSfnt(view.getUint32(start), directoryAt(ttc, start))
}

/**
 * A collection's faces by their names, in file order, each read in place: writing every
 * face out would copy the tables they share (a CJK collection's CFF) once per face
 */
export function collectionNames(ttc: Uint8Array): FaceName[] {
  const view = new DataView(ttc.buffer, ttc.byteOffset, ttc.byteLength)
  return Array.from({ length: collectionCount(ttc) }, (_, i) =>
    faceName(names(directoryAt(ttc, view.getUint32(12 + 4 * i)).get('name'))),
  )
}

function checksum(bytes: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < bytes.length; i += 4)
    sum =
      (sum +
        (((bytes[i]! << 24) |
          ((bytes[i + 1] ?? 0) << 16) |
          ((bytes[i + 2] ?? 0) << 8) |
          (bytes[i + 3] ?? 0)) >>>
          0)) >>>
      0
  return sum
}

/** an sfnt of `flavor` with these tables, sorted by tag, checksums and head's adjustment set */
export function writeSfnt(flavor: number, tableMap: Map<string, Uint8Array>): Uint8Array {
  const tags = [...tableMap.keys()].sort()
  const n = tags.length
  let size = 12 + 16 * n
  for (const tag of tags) size += (tableMap.get(tag)!.length + 3) & ~3
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  const pow = 2 ** Math.floor(Math.log2(n || 1))
  view.setUint32(0, flavor)
  view.setUint16(4, n)
  view.setUint16(6, pow * 16)
  view.setUint16(8, Math.log2(pow))
  view.setUint16(10, n * 16 - pow * 16)
  let offset = 12 + 16 * n
  let headAt = -1
  tags.forEach((tag, i) => {
    const table = tableMap.get(tag)!
    const at = 12 + i * 16
    for (let k = 0; k < 4; k++) out[at + k] = tag.charCodeAt(k)
    out.set(table, offset)
    if (tag === 'head' && table.length >= 12) {
      headAt = offset
      view.setUint32(offset + 8, 0)
    }
    view.setUint32(at + 4, checksum(out.subarray(offset, offset + table.length)))
    view.setUint32(at + 8, offset)
    view.setUint32(at + 12, table.length)
    offset += (table.length + 3) & ~3
  })
  if (headAt >= 0) view.setUint32(headAt + 8, (0xb1b0afba - checksum(out)) >>> 0)
  return out
}

export interface Axis {
  tag: string
  name: string
  min: number
  default: number
  max: number
}

/** a face by its names: the typographic family and style, else the legacy ones */
export interface FaceName {
  family: string
  style: string
}

function faceName(strings: Map<number, string>): FaceName {
  return {
    family: strings.get(16) ?? strings.get(1) ?? '',
    style: strings.get(17) ?? strings.get(2) ?? '',
  }
}

export interface FontInfo {
  family: string
  style: string
  version: string
  designer: string
  license: string
  glyphCount: number
  unitsPerEm: number
  /** CFF outlines save as OTF, TrueType outlines as TTF */
  cff: boolean
  axes: Axis[]
  /** every mapped code point, sorted */
  chars: number[]
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

function utf16be(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i + 1 < bytes.length; i += 2)
    s += String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!)
  return s
}

/** the name table's strings by name ID, preferring Windows English, then any Unicode, then Mac */
function names(name: Uint8Array | undefined): Map<number, string> {
  const out = new Map<number, string>()
  if (!name || name.length < 6) return out
  const v = view(name)
  const count = v.getUint16(2)
  const storage = v.getUint16(4)
  const rank = new Map<number, number>()
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 12
    if (at + 12 > name.length) break
    const platform = v.getUint16(at)
    const encoding = v.getUint16(at + 2)
    const language = v.getUint16(at + 4)
    const id = v.getUint16(at + 6)
    const length = v.getUint16(at + 8)
    const offset = storage + v.getUint16(at + 10)
    const score =
      platform === 3 && language === 0x409
        ? 4
        : platform === 3
          ? 3
          : platform === 0
            ? 2
            : platform === 1 && encoding === 0
              ? 1
              : 0
    if (!score || score <= (rank.get(id) ?? 0) || offset + length > name.length) continue
    const bytes = name.subarray(offset, offset + length)
    out.set(id, platform === 1 ? new TextDecoder('macintosh').decode(bytes) : utf16be(bytes))
    rank.set(id, score)
  }
  return out
}

/** the code points the cmap maps to a glyph, sorted */
function mappedChars(cmap: Uint8Array | undefined): number[] {
  if (!cmap || cmap.length < 4) return []
  const v = view(cmap)
  const count = v.getUint16(2)
  let format12 = -1
  let format4 = -1
  for (let i = 0; i < count; i++) {
    const at = 4 + i * 8
    if (at + 8 > cmap.length) break
    const platform = v.getUint16(at)
    const encoding = v.getUint16(at + 2)
    const offset = v.getUint32(at + 4)
    if (offset + 2 > cmap.length) continue
    const format = v.getUint16(offset)
    const unicode =
      platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10 || encoding === 0))
    if (!unicode) continue
    if (format === 12 && format12 < 0) format12 = offset
    if (format === 4 && (format4 < 0 || (platform === 3 && encoding === 1))) format4 = offset
  }
  const chars = new Set<number>()
  if (format12 >= 0) {
    const groups = v.getUint32(format12 + 12)
    for (let g = 0; g < groups; g++) {
      const at = format12 + 16 + g * 12
      if (at + 12 > cmap.length) break
      const start = v.getUint32(at)
      const end = Math.min(v.getUint32(at + 4), 0x10ffff)
      const glyph = v.getUint32(at + 8)
      for (let c = start; c <= end; c++) if (glyph + (c - start) !== 0) chars.add(c)
    }
  } else if (format4 >= 0) {
    const segments = v.getUint16(format4 + 6) / 2
    const ends = format4 + 14
    const starts = ends + segments * 2 + 2
    const deltas = starts + segments * 2
    const ranges = deltas + segments * 2
    for (let s = 0; s < segments; s++) {
      const end = v.getUint16(ends + s * 2)
      const start = v.getUint16(starts + s * 2)
      const delta = v.getUint16(deltas + s * 2)
      const rangeAt = ranges + s * 2
      const range = v.getUint16(rangeAt)
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let glyph: number
        if (range === 0) glyph = (c + delta) & 0xffff
        else {
          const at = rangeAt + range + 2 * (c - start)
          if (at + 2 > cmap.length) continue
          glyph = v.getUint16(at)
          if (glyph) glyph = (glyph + delta) & 0xffff
        }
        if (glyph) chars.add(c)
      }
    }
  }
  return [...chars].sort((a, b) => a - b)
}

/** the variable font's axes, named from the name table */
function axesOf(fvar: Uint8Array | undefined, strings: Map<number, string>): Axis[] {
  if (!fvar || fvar.length < 16) return []
  const v = view(fvar)
  const start = v.getUint16(4)
  const count = v.getUint16(8)
  const size = v.getUint16(10)
  const axes: Axis[] = []
  for (let i = 0; i < count; i++) {
    const at = start + i * size
    if (at + 20 > fvar.length) break
    const tag = tagOf(v, at)
    axes.push({
      tag,
      min: v.getInt32(at + 4) / 65536,
      default: v.getInt32(at + 8) / 65536,
      max: v.getInt32(at + 12) / 65536,
      name: strings.get(v.getUint16(at + 18)) ?? tag,
    })
  }
  return axes
}

export function readFont(sfnt: Uint8Array): FontInfo {
  const t = tables(sfnt)
  const strings = names(t.get('name'))
  const head = t.get('head')
  const maxp = t.get('maxp')
  return {
    ...faceName(strings),
    version: (strings.get(5) ?? '').replace(/^Version\s+/i, ''),
    designer: strings.get(9) ?? '',
    license: strings.get(13) ?? '',
    glyphCount: maxp && maxp.length >= 6 ? view(maxp).getUint16(4) : 0,
    unitsPerEm: head && head.length >= 20 ? view(head).getUint16(18) : 0,
    cff: t.has('CFF ') || t.has('CFF2'),
    axes: axesOf(t.get('fvar'), strings),
    chars: mappedChars(t.get('cmap')),
  }
}
