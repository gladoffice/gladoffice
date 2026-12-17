// SPDX-License-Identifier: Apache-2.0
// Metadata of a TIFF (Exif, GPS, XMP, IPTC, Photoshop data), found and blanked in place: the
// tags leave each image's directory and the bytes they point at become zeros, so no offset in
// the file moves (docs/spec/office-hidden-data.md, picture-metadata).

const KINDS: Record<number, string> = {
  34665: 'Exif',
  34853: 'GPS',
  700: 'XMP',
  33723: 'IPTC',
  34377: 'Photoshop',
}
/** tags whose value is the offset of a directory of their own */
const SUB_DIRS = new Set([34665, 34853])
/** bytes per value, by field type (BYTE … IFD); unknown types are 0 */
const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4]

interface Plan {
  kinds: string[]
  /** each image directory with metadata tags: where it is and which entries go */
  dirs: { at: number; count: number; drop: number[] }[]
  /** byte ranges to blank: the values those tags point at */
  zero: [number, number][]
}

/** What to blank, or null when the bytes are not a TIFF this can read whole (BigTIFF too). */
function plan(b: Uint8Array): Plan | null {
  const le = b[0] === 0x49 && b[1] === 0x49
  if (b.length < 8 || (!le && !(b[0] === 0x4d && b[1] === 0x4d))) return null
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const u16 = (at: number) => view.getUint16(at, le)
  const u32 = (at: number) => view.getUint32(at, le)
  if (u16(2) !== 42) return null
  const entries = (at: number) =>
    at >= 8 && at + 2 <= b.length && at + 6 + 12 * u16(at) <= b.length ? u16(at) : -1
  /** an entry's value bytes, empty when they fit in the entry; null when past the end */
  const value = (e: number): [number, number] | null => {
    const size = (SIZE[u16(e + 2)] ?? 0) * u32(e + 4)
    if (size <= 4) return [0, 0]
    const at = u32(e + 8)
    return at + size <= b.length ? [at, at + size] : null
  }
  const out: Plan = { kinds: [], dirs: [], zero: [] }
  const seen = new Set<number>()
  for (let at = u32(4); at && !seen.has(at);) {
    seen.add(at)
    const count = entries(at)
    if (count < 0) return null
    const drop: number[] = []
    for (let i = 0; i < count; i++) {
      const e = at + 2 + 12 * i
      const tag = u16(e)
      if (!(tag in KINDS)) continue
      drop.push(i)
      if (!out.kinds.includes(KINDS[tag]!)) out.kinds.push(KINDS[tag]!)
      if (!SUB_DIRS.has(tag)) {
        const v = value(e)
        if (!v) return null
        out.zero.push(v)
        continue
      }
      const sub = u32(e + 8)
      const n = entries(sub)
      if (n < 0) return null
      out.zero.push([sub, sub + 6 + 12 * n])
      for (let j = 0; j < n; j++) {
        const v = value(sub + 2 + 12 * j)
        if (!v) return null
        out.zero.push(v)
      }
    }
    if (drop.length) out.dirs.push({ at, count, drop })
    at = u32(at + 2 + 12 * count)
  }
  return out
}

/** What metadata the TIFF carries (Exif, GPS, XMP, IPTC, Photoshop), or null when none. */
export function tiffMetadata(b: Uint8Array): { kinds: string[] } | null {
  const kinds = plan(b)?.kinds ?? []
  return kinds.length ? { kinds } : null
}

/** The TIFF without its metadata tags and their values; the pictures keep their bytes. */
export function stripTiffMetadata(b: Uint8Array): Uint8Array {
  const read = plan(b)
  if (!read?.kinds.length) return b
  const out = b.slice()
  for (const [start, end] of read.zero) out.fill(0, start, end)
  const view = new DataView(out.buffer)
  const le = b[0] === 0x49
  // each directory written again from the source bytes: its kept entries in order, then the
  // next directory's offset, then zeros where the dropped entries were
  for (const { at, count, drop } of read.dirs) {
    const end = at + 6 + 12 * count
    const kept = Array.from({ length: count }, (_, i) => i).filter((i) => !drop.includes(i))
    out.fill(0, at, end)
    view.setUint16(at, kept.length, le)
    kept.forEach((i, k) => out.set(b.subarray(at + 2 + 12 * i, at + 14 + 12 * i), at + 2 + 12 * k))
    out.set(b.subarray(end - 4, end), at + 2 + 12 * kept.length)
  }
  return out
}
