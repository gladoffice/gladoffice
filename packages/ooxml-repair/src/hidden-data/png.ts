// SPDX-License-Identifier: Apache-2.0
// Metadata chunks of a PNG (text, Exif, time), found and cut without touching the other chunks
// (docs/spec/office-hidden-data.md, picture-metadata).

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

/** Each chunk's type and byte range, or null when the bytes are not a PNG this can read. */
function chunks(b: Uint8Array): { type: string; start: number; end: number }[] | null {
  if (b.length < 8 || SIGNATURE.some((v, i) => b[i] !== v)) return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const list = []
  for (let at = 8; at < b.length;) {
    if (at + 12 > b.length) return null
    const end = at + 12 + view.getUint32(at)
    if (end > b.length) return null
    list.push({ type: String.fromCharCode(...b.subarray(at + 4, at + 8)), start: at, end })
    at = end
  }
  return list
}

/** What metadata the PNG carries (text, Exif, time), or null when none. */
export function pngMetadata(b: Uint8Array): { kinds: string[] } | null {
  const kinds = [...new Set((chunks(b) ?? []).flatMap((c) => KINDS[c.type] ?? []))]
  return kinds.length ? { kinds } : null
}

/** The PNG without its metadata chunks; every other chunk keeps its bytes. */
export function stripPngMetadata(b: Uint8Array): Uint8Array {
  const list = chunks(b)
  if (!list) return b
  const keep = list.filter((c) => !(c.type in KINDS))
  const out = new Uint8Array(8 + keep.reduce((n, c) => n + c.end - c.start, 0))
  out.set(b.subarray(0, 8))
  let at = 8
  for (const c of keep) {
    out.set(b.subarray(c.start, c.end), at)
    at += c.end - c.start
  }
  return out
}
