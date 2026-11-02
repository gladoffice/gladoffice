// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { cornerColor, removeBackground, type Pixels } from '../src/colour'

/** a 5 × 5 white picture with a red ring and white inside it */
function picture(): Pixels {
  const width = 5
  const data = new Uint8ClampedArray(width * width * 4).fill(255)
  for (let y = 1; y < 4; y++)
    for (let x = 1; x < 4; x++)
      if (x !== 2 || y !== 2) {
        const i = (y * width + x) * 4
        data[i + 1] = 0
        data[i + 2] = 0
      }
  return { width, height: width, data }
}
const alpha = (p: Pixels, x: number, y: number) => p.data[(y * p.width + x) * 4 + 3]

describe('Remove Background', () => {
  it('clears the background from the edges, keeping the subject and its inside', () => {
    const p = picture()
    expect(cornerColor(p)).toEqual([255, 255, 255])
    expect(removeBackground(p, [255, 255, 255], 10)).toBe(16)
    expect(alpha(p, 0, 0)).toBe(0)
    expect(alpha(p, 1, 1)).toBe(255)
    // the white inside the ring is not reached from the edges
    expect(alpha(p, 2, 2)).toBe(255)
  })

  it('everywhere clears every close pixel', () => {
    const p = picture()
    expect(removeBackground(p, [255, 255, 255], 10, false)).toBe(17)
    expect(alpha(p, 2, 2)).toBe(0)
  })
})
