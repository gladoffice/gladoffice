// SPDX-License-Identifier: Apache-2.0
// The first bytes of the full editor's formats (docs/spec/image-editor.md, Full picture
// editor → Formats): TGA, PDF, camera RAW and JPEG XL. Pass the whole file: TGA's footer is
// at its end and a TIFF's first directory may be anywhere. Check before `sniff` in
// `src/codec.ts`, which takes every TIFF-based RAW for a TIFF.
import { tiffAt } from './ifd'
// what a save drops is told by the bytes too: with this module, so an open loads one file for both
export { lossesOf, losslessWebp } from './losses'

// makers of cameras whose RAW files are TIFFs
const CAMERA =
  /^(?:nikon|sony|canon|olympus|om digital|panasonic|leica|pentax|ricoh|samsung|fujifilm|hasselblad|phase one|sigma)/i

/** the format the first bytes name, of TGA, PDF, camera RAW and JPEG XL */
export function sniffExtra(bytes: Uint8Array, name?: string): 'tga' | 'pdf' | 'raw' | 'jxl' | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (text(0, 5) === '%PDF-') return 'pdf'
  if ((bytes[0] === 0xff && bytes[1] === 0x0a) || text(0, 12) === '\0\0\0\x0cJXL \r\n\x87\n')
    return 'jxl'
  if (isRaw(bytes, text)) return 'raw'
  if (isTga(bytes, text, name)) return 'tga'
  return null
}

function isRaw(bytes: Uint8Array, text: (from: number, to: number) => string): boolean {
  if (text(0, 15) === 'FUJIFILMCCD-RAW' || text(4, 12) === 'ftypcrx ') return true
  // Olympus ORF and Panasonic RW2 have magics of their own
  if (['IIRO', 'IIRS', 'MMOR', 'IIU\0'].includes(text(0, 4))) return true
  if (text(0, 4) !== 'II*\0' && text(0, 4) !== 'MM\0*') return false
  if (text(8, 10) === 'CR') return true // Canon CR2
  const head = tiffAt(bytes, 0)
  const ifd0 = head?.tiff.ifd(head.first)
  if (!head || !ifd0) return false
  const has = (tag: number) => ifd0.entries.has(tag)
  if (has(0xc612)) return true // DNGVersion
  // a camera's make with its raw data in SubIFDs (NEF, ARW) or Sony's private data
  return (
    CAMERA.test(head.tiff.text(ifd0.entries.get(0x10f))) &&
    (has(0x14a) || has(0x7200) || has(0xc634))
  )
}

function isTga(
  bytes: Uint8Array,
  text: (from: number, to: number) => string,
  name?: string,
): boolean {
  if (bytes.length < 18) return false
  const u16 = (at: number) => bytes[at]! | (bytes[at + 1]! << 8)
  const [mapType, type, mapDepth, depth, descriptor] = [
    bytes[1]!,
    bytes[2]!,
    bytes[7]!,
    bytes[16]!,
    bytes[17]!,
  ]
  const kind = type & 7
  const plausible =
    mapType <= 1 &&
    [1, 2, 3, 9, 10, 11].includes(type) &&
    u16(12) > 0 &&
    u16(14) > 0 &&
    !(descriptor & 0xc0) &&
    (mapType ? [15, 16, 24, 32].includes(mapDepth) : !u16(5)) &&
    (kind === 1
      ? mapType === 1 && depth === 8
      : kind === 2
        ? [15, 16, 24, 32].includes(depth)
        : depth === 8 || depth === 16)
  if (!plausible) return false
  if (bytes.length >= 44 && text(bytes.length - 18, bytes.length) === 'TRUEVISION-XFILE.\0')
    return true
  return /\.(?:tga|icb|vda|vst)$/i.test(name ?? '')
}
