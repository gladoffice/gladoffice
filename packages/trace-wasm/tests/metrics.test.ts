// SPDX-License-Identifier: Apache-2.0
// Checks trace quality metrics and area averaging on small pictures and a PNG fixture.
import { expect, it } from 'vitest'
import { countNodes, downscale, mae } from '../src/metrics'
import type { Rgba } from '../src/types'
import { fixture, REAL } from './png'

function picture(width: number, height: number, sample: (x: number, y: number) => number): Rgba {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const shade = sample(x, y)
      data.set([shade, shade, shade, 255], (y * width + x) * 4)
    }
  }
  return { width, height, data }
}

it('measures zero MAE for identical pictures and 255 for white against black', () => {
  const white = picture(8, 8, () => 255)
  const black = picture(8, 8, () => 0)
  expect(mae(white, white)).toBe(0)
  expect(mae(white, black)).toBe(255)
})

it('a transparent pixel counts as white', () => {
  const transparent = { width: 1, height: 1, data: new Uint8ClampedArray([200, 40, 90, 0]) }
  const white = picture(1, 1, () => 255)
  expect(mae(transparent, white)).toBe(0)
})

it('counts moves, lines and curves while ignoring closes, gradients and perfect shapes', () => {
  const result = countNodes({
    width: 32,
    height: 32,
    palette: [[0, 0, 0]],
    background: -1,
    shapes: [
      {
        color: 0,
        subpaths: [
          [
            { type: 'M', x: 1, y: 1 },
            { type: 'L', x: 2, y: 2 },
            { type: 'C', x1: 2, y1: 4, x2: 1, y2: 3, x: 1, y: 1 },
            { type: 'Z' },
          ],
        ],
        gradient: {
          type: 'radial',
          cx: 2,
          cy: 2,
          r: 2,
          stops: [
            { offset: 0, color: [0, 0, 0] },
            { offset: 1, color: [255, 255, 255] },
          ],
        },
      },
      {
        color: 0,
        subpaths: [
          [
            { type: 'M', x: 1, y: 1 },
            { type: 'L', x: 2, y: 2 },
          ],
        ],
        shape: { type: 'rect', x: 1, y: 1, width: 2, height: 2, r: 0, rotation: 0 },
      },
    ],
  })
  expect(result).toBe(3)
})

it('averages fractional source pixel areas when shrinking a picture', () => {
  const input = picture(3, 2, (x) => 120 * x)
  expect(downscale(input, 2)).toEqual(picture(2, 1, (x) => (x === 0 ? 40 : 200)))
})

it('averages transparency without carrying over invisible source colours', () => {
  const input = { width: 2, height: 1, data: new Uint8ClampedArray([200, 0, 0, 255, 0, 0, 200, 0]) }
  expect(Array.from(downscale(input, 1).data)).toEqual([200, 0, 0, 128])
})

it.skipIf(!REAL)(
  'keeps the photo fixture aspect ratio and leaves a small enough picture alone',
  () => {
    const photo = fixture('photo')
    const preview = downscale(photo, 400)
    expect([preview.width, preview.height, preview.data.length]).toEqual([267, 400, 267 * 400 * 4])
    expect(downscale(photo, 800)).toBe(photo)
  },
)
