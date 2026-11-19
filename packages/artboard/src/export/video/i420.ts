// SPDX-License-Identifier: Apache-2.0
// A video frame's pixels as limited-range BT.709 I420 (docs/spec/video.md, 4, Colour of the
// MP4): the frames a canvas hands the encoder are full-range sRGB, which Chrome's H.264
// encoder writes as yuvj420p (full range) that players and platforms may show with crushed
// or washed-out contrast. Converted here, every file is tagged and coded as the broadcast
// range (16-235 luma, 16-240 chroma) that every player expects.

/** the colour space the converted frames are tagged with */
export const BT709_LIMITED: VideoColorSpaceInit = {
  primaries: 'bt709',
  transfer: 'bt709',
  matrix: 'bt709',
  fullRange: false,
}

const KR = 0.2126
const KB = 0.0722
const KG = 1 - KR - KB
const Y_SCALE = 219 / 255
const C_SCALE = 224 / 255
const CB_DIV = 2 * (1 - KB)
const CR_DIV = 2 * (1 - KR)

/**
 * RGBA pixels (`width` × `height`, 4 bytes a pixel, alpha ignored) as I420: the Y plane, then
 * the Cb and Cr planes at half size each way (each the mean of its 2 × 2 block; an odd edge
 * takes what it has).
 */
export function rgbaToI420(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const cw = Math.ceil(width / 2)
  const ch = Math.ceil(height / 2)
  const size = width * height + 2 * cw * ch
  const dst = new Uint8Array(size)
  const cbAt = width * height
  const crAt = cbAt + cw * ch
  for (let y = 0; y < height; y++) {
    let p = y * width * 4
    let o = y * width
    for (let x = 0; x < width; x++, p += 4)
      dst[o++] = Math.round(16 + Y_SCALE * (KR * rgba[p]! + KG * rgba[p + 1]! + KB * rgba[p + 2]!))
  }
  for (let cy = 0; cy < ch; cy++)
    for (let cx = 0; cx < cw; cx++) {
      let r = 0
      let g = 0
      let b = 0
      let n = 0
      for (let dy = 0; dy < 2; dy++) {
        const y = 2 * cy + dy
        if (y >= height) break
        for (let dx = 0; dx < 2; dx++) {
          const x = 2 * cx + dx
          if (x >= width) break
          const p = (y * width + x) * 4
          r += rgba[p]!
          g += rgba[p + 1]!
          b += rgba[p + 2]!
          n++
        }
      }
      r /= n
      g /= n
      b /= n
      const luma = KR * r + KG * g + KB * b
      const i = cy * cw + cx
      dst[cbAt + i] = Math.round(128 + (C_SCALE * (b - luma)) / CB_DIV)
      dst[crAt + i] = Math.round(128 + (C_SCALE * (r - luma)) / CR_DIV)
    }
  return dst
}
