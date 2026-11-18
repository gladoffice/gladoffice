// SPDX-License-Identifier: Apache-2.0
// RGBA to limited-range BT.709 I420 (docs/spec/video.md, 4, Colour of the MP4).
import { describe, expect, it } from 'vitest'
import { rgbaToI420 } from './i420'

/** a `width` × `height` frame of one colour */
const fill = (width: number, height: number, [r, g, b]: number[]) => {
  const px = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < px.length; i += 4) px.set([r!, g!, b!, 255], i)
  return px
}

/** the Y, Cb and Cr of a 2 × 2 frame of one colour */
const yuv = (rgb: number[]) => {
  const out = rgbaToI420(fill(2, 2, rgb), 2, 2)
  expect(out.length).toBe(6)
  return [out[0], out[4], out[5]]
}

describe('rgbaToI420', () => {
  it('maps known colours to limited-range BT.709 (white 235, black 16)', () => {
    expect(yuv([255, 255, 255])).toEqual([235, 128, 128])
    expect(yuv([0, 0, 0])).toEqual([16, 128, 128])
    expect(yuv([128, 128, 128])).toEqual([126, 128, 128])
    // BT.709 primaries at full level
    expect(yuv([255, 0, 0])).toEqual([63, 102, 240])
    expect(yuv([0, 255, 0])).toEqual([173, 42, 26])
    expect(yuv([0, 0, 255])).toEqual([32, 240, 118])
  })

  it('averages each 2 × 2 block for the chroma and keeps every pixel in the luma', () => {
    const px = new Uint8ClampedArray(4 * 2 * 4)
    // left half red, right half blue (4 × 2)
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 4; x++)
        px.set(x < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * 4 + x) * 4)
    const out = rgbaToI420(px, 4, 2)
    expect(out.length).toBe(8 + 2 + 2)
    expect([...out.subarray(0, 4)]).toEqual([63, 63, 32, 32])
    expect([...out.subarray(8, 10)]).toEqual([102, 240])
    expect([...out.subarray(10, 12)]).toEqual([240, 118])
  })

  it('takes an odd size, its edge chroma from the pixels it has', () => {
    const out = rgbaToI420(fill(3, 3, [255, 255, 255]), 3, 3)
    expect(out.length).toBe(9 + 4 + 4)
    expect([...out]).toEqual([...Array(9).fill(235), ...Array(8).fill(128)])
  })
})
