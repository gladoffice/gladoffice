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
  for (let at = 8; at < b.length && list.at(-1)?.type !== 'IEND';) {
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

/** How a PNG's Exif turns it, for a reader that hands on the samples as stored; 1 when it does not. */
export function pngOrientation(b: Uint8Array): number {
  const exif = chunks(b)?.find((c) => c.type === 'eXIf')
  return (exif && exifOf(b, exif).orientation) ?? 1
}

/** What metadata the PNG carries (text, Exif, time), or null when none. */
export function pngMetadata(b: Uint8Array): { kinds: string[] } | null {
  const list = chunks(b)
  if (!list?.length) return null
  const kinds = new Set(
    list.flatMap((c) =>
      c.type === 'eXIf' && exifOf(b, c).onlyOrientation ? [] : (KINDS[c.type] ?? []),
    ),
  )
  if (b.subarray(list.at(-1)!.end).some((v) => v !== 0)) kinds.add('appended data')
  return kinds.size ? { kinds: [...kinds] } : null
}

/**
 * The PNG without its metadata chunks and anything after its last chunk; every other chunk
 * keeps its bytes, and a turn the Exif gives the picture stays as an Exif of only that.
 */
export function stripPngMetadata(b: Uint8Array): Uint8Array {
  const list = chunks(b)
  if (!list) return b
  const pieces = [b.subarray(0, 8)]
  for (const c of list) {
    const turn = c.type === 'eXIf' ? (exifOf(b, c).orientation ?? 1) : 1
    if (turn > 1) pieces.push(pngChunk('eXIf', orientationExif(turn)))
    if (!(c.type in KINDS)) pieces.push(b.subarray(c.start, c.end))
  }
  return concat(pieces)
}
