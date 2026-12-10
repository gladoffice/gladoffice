// SPDX-License-Identifier: Apache-2.0
// Verify a letter's counter traces as a hole in the letter, not a background-coloured shape.
import { expect, it } from 'vitest'
import { mae } from '../src/metrics'
import { presetSettings } from '../src/settings'
import { tracePicture } from '../src/pipeline'
import { rasterize } from '../src/raster'
import type { Rgba } from '../src/types'
import { testCore } from './core'

/** a navy "O" (a ring) and an "8"-like pair of rings, anti-aliased, on cream */
function rings(): Rgba {
  const width = 240
  const height = 160
  const data = new Uint8ClampedArray(width * height * 4)
  const rings = [
    [60, 80, 50, 26],
    [170, 50, 30, 14],
    [170, 112, 30, 14],
  ]
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let ink = 0
      for (let s = 0; s < 16; s++) {
        const px = x + ((s % 4) + 0.5) / 4
        const py = y + (Math.floor(s / 4) + 0.5) / 4
        if (
          rings.some(
            ([cx, cy, r, h]) =>
              Math.hypot(px - cx!, py - cy!) <= r! && Math.hypot(px - cx!, py - cy!) >= h!,
          )
        )
          ink++
      }
      const t = ink / 16
      const p = (y * width + x) * 4
      data.set([250 + (20 - 250) * t, 246 + (38 - 246) * t, 238 + (58 - 238) * t, 255], p)
    }
  return { width, height, data }
}

it('a letter counter is a hole in the letter, not a shape of the background colour', async () => {
  const picture = rings()
  const settings = { ...presetSettings('flat'), perfectShapes: false }
  const result = await tracePicture(await testCore(), picture, settings)
  const navy = result.palette.findIndex(([r, , b]) => r < 100 && b < 120)
  const cream = result.palette.findIndex(([r]) => r > 200)
  // the background, and the rings with holes; no cream shape on top of a ring
  const creams = result.shapes.filter((s) => s.color === cream)
  expect(creams).toHaveLength(1)
  const inks = result.shapes.filter((s) => s.color === navy)
  expect(inks.length).toBeGreaterThan(0)
  for (const ring of inks) {
    expect(ring.evenOdd).toBe(true)
    expect(ring.subpaths.length).toBeGreaterThanOrEqual(2)
  }
  expect(mae(rasterize(result, picture.width, picture.height), picture)).toBeLessThan(1.5)
})
