// SPDX-License-Identifier: Apache-2.0
import type { FaceStyle } from '@gladoffice/platform/font-embed'
import { sha256Hex } from '@gladoffice/platform/sha256'
import { nameString } from '../sfnt'
import { writeSfnt } from '../sfnt'
import { DROPPED } from './merge'

/**
 * A face finished for Word and PowerPoint (docs/spec/font-embedding.md, section 4, Faces
 * Word and PowerPoint use): named and flagged as the style it is written for, without STAT
 * or variation tables, with only the Windows cmap records, and nothing after its last table.
 */

const STYLE_NAME: Record<FaceStyle, string> = {
  regular: 'Regular',
  bold: 'Bold',
  italic: 'Italic',
  boldItalic: 'Bold Italic',
}
/** OS/2 fsSelection bits 0 (Italic), 5 (Bold) and 6 (Regular) */
const SELECTION: Record<FaceStyle, number> = {
  regular: 0x40,
  bold: 0x20,
  italic: 0x01,
  boldItalic: 0x21,
}
/** head.macStyle bits 0 (Bold) and 1 (Italic) */
const MAC_STYLE: Record<FaceStyle, number> = { regular: 0, bold: 1, italic: 2, boldItalic: 3 }

/** Names written anew; 16 and 17 (typographic), 18, 21, 22, 25 and 256+ (STAT, fvar) go. */
const RENAMED = new Set([1, 2, 3, 4, 6, 16, 17, 18, 21, 22, 25])

/** A PostScript name part: printable ASCII without the delimiters it forbids. */
const postscriptPart = (text: string) => text.replace(/[^\x21-\x7e]|[[\](){}<>/%]/g, '')

/**
 * `Family-Style` within PostScript's 63 characters; a family that loses more than its spaces
 * gets a hash of its whole name, so two CJK families never share one (section 4).
 */
function postscriptName(family: string, style: string): string {
  const ascii = postscriptPart(family)
  const tag =
    ascii === family.replace(/ /g, '')
      ? ''
      : sha256Hex(new TextEncoder().encode(family)).slice(0, 8).toUpperCase()
  const suffix = `${tag}-${style}`
  return `${(ascii || 'Font').slice(0, 63 - suffix.length)}${suffix}`
}

/** Tables a single face keeps that a face merged from slices cannot (merge.ts, DROPPED). */
const VERTICAL = new Set(['vhea', 'vmtx', 'VORG'])

interface NameRecord {
  platform: number
  encoding: number
  language: number
  id: number
  bytes: Uint8Array
}

const utf16 = (text: string) => {
  const out = new Uint8Array(text.length * 2)
  const v = new DataView(out.buffer)
  for (let i = 0; i < text.length; i++) v.setUint16(i * 2, text.charCodeAt(i))
  return out
}

/** The `name` table: the kept records of `old` and the family's names in English (Windows). */
function nameTable(
  face: Uint8Array,
  old: Uint8Array | undefined,
  family: string,
  style: FaceStyle,
) {
  const records: NameRecord[] = []
  if (old && old.length >= 6) {
    const v = new DataView(old.buffer, old.byteOffset, old.byteLength)
    const strings = v.getUint16(4)
    for (let i = 0; i < v.getUint16(2); i++) {
      const at = 6 + i * 12
      if (at + 12 > old.length) break
      const id = v.getUint16(at + 6)
      if (RENAMED.has(id) || id >= 256) continue
      const start = strings + v.getUint16(at + 10)
      const bytes = old.slice(start, start + v.getUint16(at + 8))
      records.push({
        platform: v.getUint16(at),
        encoding: v.getUint16(at + 2),
        language: v.getUint16(at + 4),
        id,
        bytes,
      })
    }
  }
  const name = STYLE_NAME[style]
  const postscript = postscriptName(family, name.replace(' ', ''))
  const version = nameString(face, 5)
  const own: [number, string][] = [
    [1, family],
    [2, name],
    [3, version ? `${version};${postscript}` : postscript],
    [4, `${family} ${name}`],
    [6, postscript],
  ]
  for (const [id, text] of own)
    records.push({ platform: 3, encoding: 1, language: 0x409, id, bytes: utf16(text) })
  records.sort(
    (a, b) =>
      a.platform - b.platform || a.encoding - b.encoding || a.language - b.language || a.id - b.id,
  )
  const header = 6 + records.length * 12
  const size = records.reduce((sum, r) => sum + r.bytes.length, header)
  const out = new Uint8Array(size)
  const v = new DataView(out.buffer)
  v.setUint16(2, records.length)
  v.setUint16(4, header)
  let offset = 0
  records.forEach((r, i) => {
    const at = 6 + i * 12
    v.setUint16(at, r.platform)
    v.setUint16(at + 2, r.encoding)
    v.setUint16(at + 4, r.language)
    v.setUint16(at + 6, r.id)
    v.setUint16(at + 8, r.bytes.length)
    v.setUint16(at + 10, offset)
    out.set(r.bytes, header + offset)
    offset += r.bytes.length
  })
  return out
}

/**
 * The cmap with only its Windows records and the Unicode variation sequences (0, 5: the
 * format 14 subtable an ideographic variant needs), when it has Windows records and its
 * subtables follow them.
 */
function windowsCmap(cmap: Uint8Array): Uint8Array {
  const v = new DataView(cmap.buffer, cmap.byteOffset, cmap.byteLength)
  const count = v.getUint16(2)
  const records = Array.from({ length: count }, (_, i) => ({
    platform: v.getUint16(4 + i * 8),
    encoding: v.getUint16(6 + i * 8),
    offset: v.getUint32(8 + i * 8),
  }))
  const kept = records.filter((r) => r.platform === 3 || (r.platform === 0 && r.encoding === 5))
  const header = 4 + count * 8
  const within = records.every((r) => r.offset >= header)
  if (!kept.some((r) => r.platform === 3) || kept.length === count || !within) return cmap
  const shift = (count - kept.length) * 8
  const out = new Uint8Array(cmap.length - shift)
  const o = new DataView(out.buffer)
  o.setUint16(2, kept.length)
  kept.forEach((r, i) => {
    o.setUint16(4 + i * 8, r.platform)
    o.setUint16(6 + i * 8, r.encoding)
    o.setUint32(8 + i * 8, r.offset - shift)
  })
  out.set(cmap.subarray(header), header - shift)
  return out
}

/** `bytes`, one static single-face sfnt, finished as `family`'s `style` face. */
export function officeFace(bytes: Uint8Array, family: string, style: FaceStyle): Uint8Array {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tables = new Map<string, Uint8Array>()
  for (let i = 0; i < v.getUint16(4); i++) {
    const entry = 12 + i * 16
    const tag = String.fromCharCode(...bytes.subarray(entry, entry + 4))
    const at = v.getUint32(entry + 8)
    if (!DROPPED.has(tag) || VERTICAL.has(tag))
      tables.set(tag, bytes.slice(at, at + v.getUint32(entry + 12)))
  }
  tables.set('name', nameTable(bytes, tables.get('name'), family, style))
  const os2 = tables.get('OS/2')
  if (os2 && os2.length >= 64) {
    const o = new DataView(os2.buffer)
    o.setUint16(62, (o.getUint16(62) & ~0x61) | SELECTION[style])
  }
  const head = tables.get('head')
  if (head && head.length >= 54) {
    const h = new DataView(head.buffer)
    h.setUint32(8, 0)
    h.setUint16(44, (h.getUint16(44) & ~3) | MAC_STYLE[style])
  }
  const cmap = tables.get('cmap')
  if (cmap && cmap.length >= 4) tables.set('cmap', windowsCmap(cmap))
  return writeSfnt(v.getUint32(0), tables)
}
