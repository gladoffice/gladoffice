// SPDX-License-Identifier: Apache-2.0
// BMP out (docs/spec/image-editor.md, Full image editor → Formats): 32-bit BGRA with a
// BITMAPV5HEADER naming the channel masks (BI_BITFIELDS, uncompressed), bottom-up. Safari
// does not open the shorter BITMAPV4HEADER with an sRGB colour space.
import type { Pixels } from '../pixels'

const HEADER = 14 + 124

/** the picture as a 32-bit BMP */
export function encodeBmp(p: Pixels): Uint8Array {
  const { width, height, data } = p
  const out = new Uint8Array(HEADER + width * height * 4)
  const view = new DataView(out.buffer)
  out[0] = 0x42 // 'BM'
  out[1] = 0x4d
  view.setUint32(2, out.length, true)
  view.setUint32(10, HEADER, true)
  view.setUint32(14, 124, true)
  view.setInt32(18, width, true)
  view.setInt32(22, height, true) // positive: bottom-up
  view.setUint16(26, 1, true) // planes
  view.setUint16(28, 32, true)
  view.setUint32(30, 3, true) // BI_BITFIELDS
  view.setUint32(34, width * height * 4, true)
  view.setUint32(38, 2835, true) // 72 dpi
  view.setUint32(42, 2835, true)
  view.setUint32(54, 0x00ff0000, true) // red, green, blue and alpha masks
  view.setUint32(58, 0x0000ff00, true)
  view.setUint32(62, 0x000000ff, true)
  view.setUint32(66, 0xff000000, true)
  view.setUint32(70, 0x73524742, true) // 'sRGB'
  view.setUint32(122, 4, true) // LCS_GM_IMAGES
  for (let y = 0; y < height; y++) {
    let to = HEADER + (height - 1 - y) * width * 4
    for (let x = 0, from = y * width * 4; x < width; x++, from += 4) {
      out[to++] = data[from + 2]!
      out[to++] = data[from + 1]!
      out[to++] = data[from]!
      out[to++] = data[from + 3]!
    }
  }
  return out
}
