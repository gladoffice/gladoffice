// SPDX-License-Identifier: Apache-2.0
// A minimal TIFF directory reader, for the camera RAW previews and the first-bytes check
// (docs/spec/image-editor.md, Full image editor → Formats). Every read is bounds-checked:
// these files come from anywhere.

export const latin1 = (b: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...b.subarray(from, to))
export const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

/** a tag's value: its type, count and where its bytes start in the file */
export interface Entry {
  type: number
  count: number
  at: number
}

// bytes per value of each TIFF type (13 is an IFD offset)
const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4]

export class Tiff {
  constructor(
    readonly bytes: Uint8Array,
    /** little-endian ("II") */
    readonly le: boolean,
    /** where the offsets count from */
    readonly base: number,
  ) {}

  u16(at: number): number {
    const [a, b] = [this.bytes[at] ?? 0, this.bytes[at + 1] ?? 0]
    return this.le ? a | (b << 8) : (a << 8) | b
  }

  u32(at: number): number {
    return this.le
      ? this.u16(at) + this.u16(at + 2) * 65536
      : this.u16(at) * 65536 + this.u16(at + 2)
  }

  /** the IFD at `at` (absolute): its entries and the next IFD's position (0: none) */
  ifd(at: number): { entries: Map<number, Entry>; next: number } | null {
    const n = this.u16(at)
    if (at < 0 || !n || n > 1000 || at + 6 + n * 12 > this.bytes.length) return null
    const entries = new Map<number, Entry>()
    for (let i = 0, e = at + 2; i < n; i++, e += 12) {
      const type = this.u16(e + 2)
      const count = this.u32(e + 4)
      const size = (SIZES[type] ?? 0) * count
      if (!size) continue
      entries.set(this.u16(e), { type, count, at: size <= 4 ? e + 8 : this.base + this.u32(e + 8) })
    }
    const next = this.u32(at + 2 + n * 12)
    return { entries, next: next ? this.base + next : 0 }
  }

  /** the numbers of a BYTE, SHORT, LONG or IFD value (at most 64) */
  nums(e: Entry | undefined): number[] {
    if (!e) return []
    const size = SIZES[e.type] ?? 0
    const read =
      e.type === 3
        ? (at: number) => this.u16(at)
        : e.type === 4 || e.type === 13
          ? (at: number) => this.u32(at)
          : (at: number) => this.bytes[at]!
    if (![1, 3, 4, 7, 13].includes(e.type) || e.at + size * e.count > this.bytes.length) return []
    return Array.from({ length: Math.min(e.count, 64) }, (_, i) => read(e.at + i * size))
  }

  /** an ASCII value */
  text(e: Entry | undefined): string {
    if (!e || e.at + e.count > this.bytes.length) return ''
    return String.fromCharCode(...this.bytes.subarray(e.at, e.at + Math.min(e.count, 64))).replace(
      /\0.*$/s,
      '',
    )
  }
}

/** the TIFF header at `base` ("II" or "MM", any magic) and its first IFD's position */
export function tiffAt(bytes: Uint8Array, base: number): { tiff: Tiff; first: number } | null {
  const order = String.fromCharCode(bytes[base] ?? 0, bytes[base + 1] ?? 0)
  if (order !== 'II' && order !== 'MM') return null
  const tiff = new Tiff(bytes, order === 'II', base)
  return { tiff, first: base + tiff.u32(base + 4) }
}

/** directories a TIFF may have in all (pages, sub-IFDs, EXIF and GPS), and pixels a page */
const MAX_IFDS = 64
const MAX_TIFF_PIXELS = 150_000_000
const MAX_TIFF_SIDE = 16384
/** the tags whose values point at more directories (UTIF.js follows them all) */
const SUB_IFDS = new Set([330, 34665, 34853, 61440])

/**
 * Whether a TIFF's directories are safe to hand to UTIF.js (docs/spec/image-editor.md,
 * Formats): at most 64 directories reached once each (UTIF.js loops on a cycle), at most
 * 1,000 tags a directory, every tag's values inside the file (UTIF.js reads as many as a
 * tag claims), and every page at most 16,384 px a side and 150 million pixels.
 */
export function tiffWithinLimits(bytes: Uint8Array): boolean {
  const head = tiffAt(bytes, 0)
  if (!head) return false
  const { tiff } = head
  const seen = new Set<number>()
  const queue = [head.first]
  while (queue.length) {
    const at = queue.shift()!
    if (seen.has(at) || seen.size >= MAX_IFDS) return false
    seen.add(at)
    const n = tiff.u16(at)
    if (at < 8 || n > 1000 || at + 6 + n * 12 > bytes.length) return false
    let width = 0
    let height = 0
    for (let i = 0, e = at + 2; i < n; i++, e += 12) {
      const tag = tiff.u16(e)
      const type = tiff.u16(e + 2)
      const count = tiff.u32(e + 4)
      const size = (SIZES[type] ?? 0) * count
      const where = size <= 4 ? e + 8 : tiff.u32(e + 8)
      if (size > bytes.length || where + size > bytes.length) return false
      const entry = { type, count, at: where }
      if (tag === 256) width = tiff.nums(entry)[0] ?? 0
      if (tag === 257) height = tiff.nums(entry)[0] ?? 0
      if (SUB_IFDS.has(tag)) for (const sub of tiff.nums(entry)) queue.push(sub)
    }
    if (width > MAX_TIFF_SIDE || height > MAX_TIFF_SIDE || width * height > MAX_TIFF_PIXELS)
      return false
    const next = tiff.u32(at + 2 + n * 12)
    if (next) queue.push(next)
  }
  return true
}
