// SPDX-License-Identifier: Apache-2.0
// Metadata chunks of a WebP (Exif, XMP), found and cut without touching the other chunks
// (docs/spec/office-hidden-data.md, picture-metadata).
import { concat } from '@gladoffice/platform/png'
import { orientationExif, readExif } from './jpeg'

const KINDS: Record<string, string> = { EXIF: 'Exif', 'XMP ': 'XMP' }
/** the extended header's flags for the Exif and XMP chunks */
const [EXIF_FLAG, XMP_FLAG] = [0x08, 0x04]

const ascii = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4))

type Chunk = { type: string; start: number; end: number }

/**
 * Each chunk's type and byte range (padding included) within the RIFF size, and where that
 * size ends (decoders ignore what follows); null when this cannot read it.
 */
function chunks(b: Uint8Array): { list: Chunk[]; end: number } | null {
  if (b.length < 12 || ascii(b, 0) !== 'RIFF' || ascii(b, 8) !== 'WEBP') return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const riffEnd = 8 + view.getUint32(4, true)
  if (riffEnd > b.length) return null
  const list: Chunk[] = []
  for (let at = 12; at < riffEnd;) {
    if (at + 8 > riffEnd) return null
    const size = view.getUint32(at + 4, true)
    const end = at + 8 + size + (size % 2)
    if (end > riffEnd) return null
    list.push({ type: ascii(b, at), start: at, end })
    at = end
  }
  return { list, end: riffEnd }
}

export { chunks as webpChunks }

/** an EXIF chunk's Exif; some writers put a JPEG's `Exif\0\0` before it */
const exifOf = (b: Uint8Array, c: { start: number; end: number }) =>
  readExif(b, c.start + (ascii(b, c.start + 8) === 'Exif' ? 14 : 8), c.end)

/** What metadata the WebP carries (Exif, XMP), or null when none. */
export function webpMetadata(b: Uint8Array): { kinds: string[] } | null {
  const kinds = [
    ...new Set(
      (chunks(b)?.list ?? []).flatMap((c) =>
        c.type === 'EXIF' && exifOf(b, c).onlyOrientation ? [] : (KINDS[c.type] ?? []),
      ),
    ),
  ]
  return kinds.length ? { kinds } : null
}

/**
 * The WebP without its Exif and XMP chunks; its header's flags and size follow. A turn the Exif
 * gives the picture stays as an Exif of only that.
 */
export function stripWebpMetadata(b: Uint8Array): Uint8Array {
  const read = chunks(b)
  if (!read) return b
  let turn = 1
  const pieces = [b.subarray(0, 12)]
  for (const c of read.list) {
    if (c.type === 'EXIF' && turn === 1) {
      turn = exifOf(b, c).orientation ?? 1
      const exif = orientationExif(turn)
      if (turn > 1) pieces.push(concat([[0x45, 0x58, 0x49, 0x46, exif.length, 0, 0, 0], exif]))
    }
    if (!(c.type in KINDS)) pieces.push(b.subarray(c.start, c.end))
  }
  const out = concat([...pieces, b.subarray(read.end)])
  // the extended header is the first chunk
  if (ascii(out, 12) === 'VP8X')
    out[20] = (out[20]! & ~(EXIF_FLAG | XMP_FLAG)) | (turn > 1 ? EXIF_FLAG : 0)
  new DataView(out.buffer).setUint32(4, out.length - (b.length - read.end) - 8, true)
  return out
}
