// SPDX-License-Identifier: Apache-2.0
// Metadata chunks of a PNG (text, Exif, time), found and cut without touching the other chunks
// (docs/spec/office-hidden-data.md, picture-metadata).
import { concat, pngChunk } from '@gladoffice/platform/png'
import { orientationExif, readExif } from './jpeg'

const KINDS: Record<string, string> = {
  tEXt: 'text',
  zTXt: 'text',
  iTXt: 'text',
  eXIf: 'Exif',
  tIME: 'time',
  // Content Credentials (C2PA): the creator and the edit history
  caBX: 'C2PA',
}
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

interface Chunk {
  type: string
  start: number
  end: number
}

/** Each chunk's type and byte range, or null when the bytes are not a PNG this can read. */
function chunks(b: Uint8Array): Chunk[] | null {
  if (b.length < 8 || SIGNATURE.some((v, i) => b[i] !== v)) return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const list: Chunk[] = []
  for (let at = 8; at < b.length;) {
    if (at + 12 > b.length) return null
    const end = at + 12 + view.getUint32(at)
    if (end > b.length) return null
    list.push({ type: String.fromCharCode(...b.subarray(at + 4, at + 8)), start: at, end })
    at = end
  }
  return list
}

/** an eXIf chunk's Exif */
const exifOf = (b: Uint8Array, c: Chunk) => readExif(b, c.start + 8, c.end - 4)

/** What metadata the PNG carries (text, Exif, time), or null when none. */
export function pngMetadata(b: Uint8Array): { kinds: string[] } | null {
  const kinds = [
    ...new Set(
      (chunks(b) ?? []).flatMap((c) =>
        c.type === 'eXIf' && exifOf(b, c).onlyOrientation ? [] : (KINDS[c.type] ?? []),
      ),
    ),
  ]
  return kinds.length ? { kinds } : null
}

/**
 * The PNG without its metadata chunks; every other chunk keeps its bytes, and a turn the
 * Exif gives the picture stays as an Exif of only that.
 */
export function stripPngMetadata(b: Uint8Array): Uint8Array {
  const list = chunks(b)
  if (!list) return b
  const pieces = [b.subarray(0, 8)]
  for (const c of list) {
    const turn = c.type === 'eXIf' ? (exifOf(b, c).orientation ?? 1) : 1
    if (turn > 1 && turn <= 8) pieces.push(pngChunk('eXIf', orientationExif(turn)))
    if (!(c.type in KINDS)) pieces.push(b.subarray(c.start, c.end))
  }
  return concat(pieces)
}
