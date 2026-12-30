// SPDX-License-Identifier: Apache-2.0
/**
 * Just enough of the OpenType file format to pick a face and check its license: the
 * faces of a collection (`.ttc`), their names, style and OS/2 `fsType`, and the
 * characters each maps.
 */

const tag = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** Where each face's table directory starts: one entry for a single font. */
function faceOffsets(bytes: Uint8Array): number[] {
  if (bytes.byteLength < 12) return []
  if (tag(bytes, 0) !== 'ttcf') return [0]
  const v = view(bytes)
  return Array.from({ length: v.getUint32(8) }, (_, i) => v.getUint32(12 + i * 4))
}

/** The number of faces in a font file (a collection has several). */
export function faceCount(bytes: Uint8Array): number {
  return faceOffsets(bytes).length
}

/** The table directory entry of `name` in face `index`, or -1. */
function entryOf(bytes: Uint8Array, index: number, name: string): number {
  const start = faceOffsets(bytes)[index]
  if (start === undefined) return -1
  const count = view(bytes).getUint16(start + 4)
  for (let i = 0; i < count; i++) {
    const entry = start + 12 + i * 16
    if (tag(bytes, entry) === name) return entry
  }
  return -1
}

/** A table of face `index`: its offset and length in `bytes`, or null. */
export function table(
  bytes: Uint8Array,
  index: number,
  name: string,
): { at: number; length: number } | null {
  const entry = entryOf(bytes, index, name)
  if (entry < 0) return null
  const v = view(bytes)
  return { at: v.getUint32(entry + 8), length: v.getUint32(entry + 12) }
}

/** The OpenType checksum: the sum of the big-endian 32-bit words, zero-padded. */
export function sfntChecksum(data: Uint8Array): number {
  const padded = new Uint8Array((data.length + 3) & ~3)
  padded.set(data)
  const v = new DataView(padded.buffer)
  let sum = 0
  for (let i = 0; i < padded.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0
  return sum
}

/** The single face's OS/2 table, when it has `ulCodePageRange1` (version 1 and later). */
function codePageTable(bytes: Uint8Array): { entry: number; at: number; length: number } | null {
  if (bytes.byteLength < 12 || tag(bytes, 0) === 'ttcf') return null
  const entry = entryOf(bytes, 0, 'OS/2')
  if (entry < 0) return null
  const v = view(bytes)
  const at = v.getUint32(entry + 8)
  const length = v.getUint32(entry + 12)
  if (length < 86 || at + length > bytes.byteLength || v.getUint16(at) < 1) return null
  return { entry, at, length }
}

/** OS/2 `ulCodePageRange1` of a single face, or undefined when it has none. */
export function codePageRange1(bytes: Uint8Array): number | undefined {
  const os2 = codePageTable(bytes)
  return os2 ? view(bytes).getUint32(os2.at + 78) : undefined
}

/**
 * The face with code page `bit` set in OS/2 `ulCodePageRange1`, its OS/2 checksum and
 * `head.checkSumAdjustment` written anew; `bytes` itself when the bit is set already or
 * the face has no such field (docs/spec/font-embedding.md, section 5, Setting a bit).
 */
export function withCodePageBit(bytes: Uint8Array, bit: number): Uint8Array {
  const os2 = codePageTable(bytes)
  if (!os2) return bytes
  const range = view(bytes).getUint32(os2.at + 78)
  if ((range >>> bit) & 1) return bytes
  // a copy: a Node Buffer's slice() shares the caller's memory
  const out = new Uint8Array(bytes)
  const v = view(out)
  v.setUint32(os2.at + 78, (range | (1 << bit)) >>> 0)
  v.setUint32(os2.entry + 4, sfntChecksum(out.subarray(os2.at, os2.at + os2.length)))
  const head = table(out, 0, 'head')
  if (head && head.length >= 12 && head.at + 12 <= out.length) {
    v.setUint32(head.at + 8, 0)
    v.setUint32(head.at + 8, (0xb1b0afba - sfntChecksum(out)) >>> 0)
  }
  return out
}

/** Name `id` of face `index` (Windows or Unicode names first, then Macintosh), or ''. */
export function nameString(bytes: Uint8Array, id: number, index = 0): string {
  const names = table(bytes, index, 'name')
  if (!names) return ''
  const v = view(bytes)
  const count = v.getUint16(names.at + 2)
  const strings = names.at + v.getUint16(names.at + 4)
  let mac = ''
  for (let i = 0; i < count; i++) {
    const record = names.at + 6 + i * 12
    if (v.getUint16(record + 6) !== id) continue
    const platform = v.getUint16(record)
    const length = v.getUint16(record + 8)
    const at = strings + v.getUint16(record + 10)
    // Windows and Unicode names are UTF-16BE; Macintosh Roman is ASCII for these names
    if (platform === 3 || platform === 0) {
      let out = ''
      for (let j = 0; j < length; j += 2) out += String.fromCharCode(v.getUint16(at + j))
      return out
    }
    if (platform === 1 && !mac) mac = String.fromCharCode(...bytes.subarray(at, at + length))
  }
  return mac
}

/** The PostScript name (name ID 6) of face `index`, or '' when it has none. */
export function postscriptName(bytes: Uint8Array, index = 0): string {
  return nameString(bytes, 6, index)
}

/** The face of a collection whose PostScript name is `name` (0 when none matches). */
export function faceIndexOf(bytes: Uint8Array, name: string): number {
  const count = faceCount(bytes)
  for (let i = 0; i < count; i++) if (postscriptName(bytes, i) === name) return i
  return 0
}

/** The OS/2 `fsType` of face `index` (0, no restriction, without an OS/2 table). */
function fsType(bytes: Uint8Array, index = 0): number {
  const os2 = table(bytes, index, 'OS/2')
  return os2 && os2.length >= 10 ? view(bytes).getUint16(os2.at + 8) : 0
}

/**
 * Whether face `index`'s OS/2 `fsType` forbids embedding it in a document: Restricted
 * License embedding (bit 1 without the Preview & Print or Editable bits, which win when
 * an old font sets several), or Bitmap embedding only (bit 9: no outlines may be
 * embedded). A face without an OS/2 table carries no restriction.
 */
export function forbidsEmbedding(bytes: Uint8Array, index = 0): boolean {
  const bits = fsType(bytes, index)
  return (bits & 0x000e) === 0x0002 || (bits & 0x0200) !== 0
}

/** Bit 8 of `fsType`: the face may be embedded only whole, never subset. */
export function forbidsSubsetting(bytes: Uint8Array, index = 0): boolean {
  return (fsType(bytes, index) & 0x0100) !== 0
}

/** The weight and slant face `index` declares (OS/2, else `head.macStyle`). */
export function faceStyle(bytes: Uint8Array, index = 0): { weight: number; italic: boolean } {
  const v = view(bytes)
  const os2 = table(bytes, index, 'OS/2')
  if (os2 && os2.length >= 64) {
    const selection = v.getUint16(os2.at + 62)
    // fsSelection bit 0 italic, bit 9 oblique
    return { weight: v.getUint16(os2.at + 4), italic: (selection & 0x0201) !== 0 }
  }
  const head = table(bytes, index, 'head')
  const mac = head ? v.getUint16(head.at + 44) : 0
  return { weight: mac & 1 ? 700 : 400, italic: (mac & 2) !== 0 }
}

/** Format 4 (BMP) or format 12 (full repertoire) subtable mappings into `out`. */
function readSubtable(v: DataView, at: number, out: Map<number, number>): void {
  const format = v.getUint16(at)
  if (format === 12) {
    const groups = v.getUint32(at + 12)
    for (let g = 0; g < groups; g++) {
      const entry = at + 16 + g * 12
      const start = v.getUint32(entry)
      const end = v.getUint32(entry + 4)
      const glyph = v.getUint32(entry + 8)
      for (let c = start; c <= end; c++) if (glyph + c - start) out.set(c, glyph + c - start)
    }
    return
  }
  if (format !== 4) return
  const segments = v.getUint16(at + 6) / 2
  const ends = at + 14
  const starts = ends + segments * 2 + 2
  const deltas = starts + segments * 2
  const offsets = deltas + segments * 2
  for (let s = 0; s < segments; s++) {
    const start = v.getUint16(starts + s * 2)
    const end = v.getUint16(ends + s * 2)
    const delta = v.getUint16(deltas + s * 2)
    const offsetAt = offsets + s * 2
    const offset = v.getUint16(offsetAt)
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let glyph: number
      if (offset === 0) glyph = (c + delta) & 0xffff
      else {
        const raw = v.getUint16(offsetAt + offset + (c - start) * 2)
        glyph = raw === 0 ? 0 : (raw + delta) & 0xffff
      }
      if (glyph) out.set(c, glyph)
    }
  }
}

/**
 * Face `index`'s Unicode character map: code point to glyph id. The full-repertoire
 * subtable (format 12) wins over the BMP one (format 4); symbol and other encodings are
 * not read.
 */
export function characterMap(bytes: Uint8Array, index = 0): Map<number, number> {
  const out = new Map<number, number>()
  const cmap = table(bytes, index, 'cmap')
  if (!cmap) return out
  const v = view(bytes)
  const count = v.getUint16(cmap.at + 2)
  let bmp = -1
  let full = -1
  for (let i = 0; i < count; i++) {
    const record = cmap.at + 4 + i * 8
    const platform = v.getUint16(record)
    const encoding = v.getUint16(record + 2)
    const at = cmap.at + v.getUint32(record + 4)
    const format = v.getUint16(at)
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))
    if (!unicode) continue
    if (format === 12 && full < 0) full = at
    if (format === 4 && bmp < 0) bmp = at
  }
  if (full >= 0) readSubtable(v, full, out)
  else if (bmp >= 0) readSubtable(v, bmp, out)
  return out
}

/** Every character face `index` maps, as a string. */
export function faceCharacters(bytes: Uint8Array, index = 0): string {
  let out = ''
  for (const code of characterMap(bytes, index).keys()) out += String.fromCodePoint(code)
  return out
}

/** The characters of `text` face `index` has no glyph for (control characters aside). */
export function missingCharacters(bytes: Uint8Array, text: string, index = 0): string {
  const map = characterMap(bytes, index)
  let out = ''
  for (const char of new Set(text)) {
    const code = char.codePointAt(0)!
    if (code >= 0x20 && !map.has(code)) out += char
  }
  return out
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
    v.setUint32(entry + 4, sfntChecksum(data))
    v.setUint32(entry + 8, offsets[i]!)
    v.setUint32(entry + 12, data.length)
    out.set(data, offsets[i]!)
    if (tag === 'head') headAt = offsets[i]!
  })
  v.setUint32(headAt + 8, (0xb1b0afba - sfntChecksum(out)) >>> 0)
  return out
}
