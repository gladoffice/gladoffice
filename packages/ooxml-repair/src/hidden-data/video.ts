// SPDX-License-Identifier: Apache-2.0
// What a camera or phone writes in an MP4 or MOV beside the film, such as where and when it was
// taken and with which device (docs/spec/office-hidden-data.md, Pictures in PDF, HTML and SVG exports).

/** user data (`©xyz`, `loci`, a drone's track), and QuickTime's keys (com.apple.quicktime.location) */
const DATA = new Set(['udta', 'meta', '©xyz', 'loci', '©day'])
/** the headers of the film, a track and its media: each starts with when it was made and changed */
const DATED = new Set(['mvhd', 'tkhd', 'mdhd'])
/** the boxes that hold these */
const INSIDE = new Set(['moov', 'trak', 'mdia', 'udta'])
/** a box named by a UUID that holds XMP */
const XMP = 'be7acfcb97a942e89c71999491e3afac'

const hex = (b: Uint8Array) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('')

/**
 * The video with those boxes made `free` boxes of zeros. No byte moves: `stco` and `co64` count
 * from the file's start. The headers' dates become 0, the format's "not said". A track's other
 * user data stays (its name, its loudness). The same bytes
 * when there is nothing to cut; what cannot be read is left as it is.
 */
export function stripVideoMetadata(b: Uint8Array): Uint8Array {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let out = b
  const copy = () => (out === b ? (out = new Uint8Array(b)) : out) // a Buffer's slice() is no copy
  const walk = (at: number, end: number, parent: string) => {
    while (at + 8 <= end) {
      const type = String.fromCharCode(...b.subarray(at + 4, at + 8))
      const short = view.getUint32(at)
      const head = short === 1 ? 16 : 8
      if (at + head > end) return
      // 0: to the file's end; inside a box it is QuickTime's end of a list
      const size =
        short === 1 ? Number(view.getBigUint64(at + 8)) : short || (parent ? 0 : end - at)
      if (size < head || at + size > end) return
      if (
        (DATA.has(type) && !(type === 'udta' && parent === 'trak')) ||
        (type === 'uuid' && hex(b.subarray(at + head, at + head + 16)) === XMP)
      ) {
        copy().set([0x66, 0x72, 0x65, 0x65], at + 4) // free
        out.fill(0, at + head, at + size)
      } else if (DATED.has(type)) {
        // after the version and flags; version 1 has 64-bit dates
        const from = at + head + 4
        const to = Math.min(from + (b[at + head] === 1 ? 16 : 8), at + size)
        if (b.subarray(from, to).some(Boolean)) copy().fill(0, from, to)
      } else if (INSIDE.has(type)) walk(at + head, at + size, type)
      at += size
    }
  }
  walk(0, b.length, '')
  return out
}
