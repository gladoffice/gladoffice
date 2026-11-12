// SPDX-License-Identifier: Apache-2.0
/**
 * The pictures of an XPS package (docs/spec/viewers.md, Fixed-page documents): JPEG and PNG
 * as they are, TIFF through the picture editor's decoder (loaded on use), JPEG XR left out.
 * Their size in 1/96 inch comes from the file's own header (pixels and resolution).
 */

export interface PictureInfo {
  type: 'png' | 'jpeg' | 'tiff' | 'other'
  width: number
  height: number
  /** dots per inch, 96 where the file does not say */
  dpiX: number
  dpiY: number
}

const u16be = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!
const u32be = (b: Uint8Array, i: number) =>
  ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0

function png(b: Uint8Array): PictureInfo {
  const info: PictureInfo = {
    type: 'png',
    width: u32be(b, 16),
    height: u32be(b, 20),
    dpiX: 96,
    dpiY: 96,
  }
  for (let at = 8; at + 8 <= b.length;) {
    const length = u32be(b, at)
    const type = String.fromCharCode(b[at + 4]!, b[at + 5]!, b[at + 6]!, b[at + 7]!)
    if (type === 'pHYs' && b[at + 16] === 1) {
      info.dpiX = u32be(b, at + 8) * 0.0254 || 96
      info.dpiY = u32be(b, at + 12) * 0.0254 || 96
    }
    if (type === 'IDAT' || type === 'IEND') break
    at += 12 + length
  }
  return info
}

function jpeg(b: Uint8Array): PictureInfo {
  const info: PictureInfo = { type: 'jpeg', width: 0, height: 0, dpiX: 96, dpiY: 96 }
  for (let at = 2; at + 4 <= b.length;) {
    if (b[at] !== 0xff) break
    const marker = b[at + 1]!
    const length = u16be(b, at + 2)
    if (marker === 0xe0 && String.fromCharCode(...b.subarray(at + 4, at + 9)) === 'JFIF\0') {
      const unit = b[at + 11]
      const x = u16be(b, at + 12)
      const y = u16be(b, at + 14)
      if (unit === 1 || unit === 2) {
        const k = unit === 2 ? 2.54 : 1
        info.dpiX = x * k || 96
        info.dpiY = y * k || 96
      }
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      info.height = u16be(b, at + 5)
      info.width = u16be(b, at + 7)
      break
    }
    at += 2 + length
  }
  return info
}

/** a picture's type, pixel size and resolution from its first bytes */
export function pictureInfo(b: Uint8Array): PictureInfo {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return png(b)
  if (b[0] === 0xff && b[1] === 0xd8) return jpeg(b)
  if (
    (b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a) ||
    (b[0] === 0x4d && b[1] === 0x4d && b[3] === 0x2a)
  )
    return { type: 'tiff', width: 0, height: 0, dpiX: 96, dpiY: 96 }
  return { type: 'other', width: 0, height: 0, dpiX: 96, dpiY: 96 }
}
