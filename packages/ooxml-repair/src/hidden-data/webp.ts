// SPDX-License-Identifier: Apache-2.0
// Metadata chunks of a WebP (Exif, XMP), found and cut without touching the other chunks
// (docs/spec/office-hidden-data.md, picture-metadata).

const KINDS: Record<string, string> = { EXIF: 'Exif', 'XMP ': 'XMP' }
/** the extended header's flags for the Exif and XMP chunks */
const FLAGS = 0x08 | 0x04

const ascii = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4))

/**
 * Each chunk's type and byte range (padding included) within the RIFF size, and where that
 * size ends (decoders ignore what follows); null when this cannot read it.
 */
function chunks(
  b: Uint8Array,
): { list: { type: string; start: number; end: number }[]; end: number } | null {
  if (b.length < 12 || ascii(b, 0) !== 'RIFF' || ascii(b, 8) !== 'WEBP') return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const riffEnd = 8 + view.getUint32(4, true)
  if (riffEnd > b.length) return null
  const list = []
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

/** What metadata the WebP carries (Exif, XMP), or null when none. */
export function webpMetadata(b: Uint8Array): { kinds: string[] } | null {
  const kinds = [...new Set((chunks(b)?.list ?? []).flatMap((c) => KINDS[c.type] ?? []))]
  return kinds.length ? { kinds } : null
}

/** The WebP without its Exif and XMP chunks; its header's flags and size follow. */
export function stripWebpMetadata(b: Uint8Array): Uint8Array {
  const read = chunks(b)
  if (!read) return b
  const keep = read.list.filter((c) => !(c.type in KINDS))
  const size = 12 + keep.reduce((n, c) => n + c.end - c.start, 0)
  const out = new Uint8Array(size + b.length - read.end)
  out.set(b.subarray(0, 12))
  let at = 12
  for (const c of keep) {
    out.set(b.subarray(c.start, c.end), at)
    if (c.type === 'VP8X') out[at + 8] = out[at + 8]! & ~FLAGS
    at += c.end - c.start
  }
  out.set(b.subarray(read.end), at)
  new DataView(out.buffer).setUint32(4, size - 8, true)
  return out
}
