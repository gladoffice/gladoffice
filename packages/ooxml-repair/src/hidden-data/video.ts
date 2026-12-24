// SPDX-License-Identifier: Apache-2.0
// What a camera or phone writes in an MP4 or MOV beside the film, such as where it was taken and
// with which device (docs/spec/office-hidden-data.md, Pictures in PDF, HTML and SVG exports).

/** user data (`©xyz`, `loci`, a drone's track), and QuickTime's keys (com.apple.quicktime.location) */
const DATA = new Set(['udta', 'meta', '©xyz', 'loci'])
/** a box named by a UUID that holds XMP */
const XMP = 'be7acfcb97a942e89c71999491e3afac'

const hex = (b: Uint8Array) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('')

/**
 * The video with those boxes made `free` boxes of zeros. No byte moves: `stco` and `co64` count
 * from the file's start. A track's other user data stays (its name, its loudness). The same bytes
 * when there is nothing to cut; what cannot be read is left as it is.
 */
export function stripVideoMetadata(b: Uint8Array): Uint8Array {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let out = b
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
        if (out === b) out = new Uint8Array(b) // a Buffer's slice() is no copy
        out.set([0x66, 0x72, 0x65, 0x65], at + 4) // free
        out.fill(0, at + head, at + size)
      } else if (type === 'moov' || type === 'trak' || type === 'udta')
        walk(at + head, at + size, type)
      at += size
    }
  }
  walk(0, b.length, '')
  return out
}
