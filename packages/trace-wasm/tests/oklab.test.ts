// SPDX-License-Identifier: Apache-2.0
// Verify colour conversion and distance in OKLab.
import { expect, it } from 'vitest'
import { deltaE, oklabPixels, oklabToSrgb, srgbToOklab } from '../src/oklab'
import type { Rgb } from '../src/types'

it('converts sRGB primaries to their OKLab coordinates', () => {
  expect(srgbToOklab(0, 0, 0)).toEqual([0, 0, 0])
  const red = srgbToOklab(255, 0, 0)
  expect(red[0]).toBeCloseTo(0.627955, 6)
  expect(red[1]).toBeCloseTo(0.224863, 6)
  expect(red[2]).toBeCloseTo(0.125846, 6)
  expect(srgbToOklab(255, 255, 255)[0]).toBeCloseTo(1, 6)
})

it('round-trips sRGB bytes and clamps out-of-gamut OKLab colours', () => {
  const colors: Rgb[] = [
    [0, 0, 0],
    [255, 255, 255],
    [29, 72, 144],
    [0, 255, 0],
    [255, 0, 255],
  ]
  for (const color of colors) expect(oklabToSrgb(...srgbToOklab(...color))).toEqual(color)
  expect(oklabToSrgb(1.5, 0, 0)).toEqual([255, 255, 255])
  expect(oklabToSrgb(-0.5, 0, 0)).toEqual([0, 0, 0])
})

it('stores three OKLab coordinates per pixel and measures ΔE on a 100-point scale', () => {
  const rgba = {
    width: 2,
    height: 1,
    data: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 0]),
  }
  const lab = oklabPixels(rgba)
  expect(lab).toBeInstanceOf(Float32Array)
  expect(lab).toHaveLength(6)
  expect([...lab.slice(0, 3)]).toEqual([0, 0, 0])
  expect(lab[3]).toBeCloseTo(1, 6)
  expect(deltaE([0.5, 0, 0], [0.5, 0, 0.12])).toBeCloseTo(12, 8)
})
