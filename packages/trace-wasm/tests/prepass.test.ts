// SPDX-License-Identifier: Apache-2.0
// Verify denoising, paper correction and local ink thresholding.
import { expect, it } from 'vitest'
import { adaptiveThreshold, bilateral, flatField, meanShift, prepass } from '../src/prepass'
import type { Rgba } from '../src/types'
import { scene } from './png'

function greyPicture(width: number, height: number, value: (x: number, y: number) => number): Rgba {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4
      data.fill(value(x, y), p, p + 3)
      data[p + 3] = 255
    }
  }
  return { width, height, data }
}

it.each([
  ['horizontal', (_x, y) => y - 4],
  ['vertical', (x, _y) => x - 4],
  ['descending diagonal', (x, y) => x - y],
  ['ascending diagonal', (x, y) => x + y - 8],
] satisfies [string, (x: number, y: number) => number][])(
  'keeps one- and two-pixel %s lines unchanged in the flat pre-pass',
  (_direction, offset) => {
    for (const thickness of [1, 2]) {
      const source = greyPicture(9, 9, (x, y) => {
        const across = offset(x, y)
        return x >= 2 && x <= 6 && y >= 2 && y <= 6 && across >= 0 && across < thickness ? 30 : 220
      })
      expect(prepass(source, 'flat')).toEqual(source)
    }
  },
)

it('keeps the original colours of a three-pixel line with slight RGB variation', () => {
  const source = greyPicture(7, 7, () => 220)
  source.data.set([40, 60, 80, 255, 47, 68, 88, 255, 46, 68, 88, 255], (3 * 7 + 2) * 4)
  expect(prepass(source, 'flat')).toEqual(source)
})

it('removes isolated salt and pepper noise in the flat pre-pass', () => {
  const source = greyPicture(9, 9, (x, y) =>
    x === 2 && y === 2 ? 0 : x === 6 && y === 6 ? 255 : 100,
  )
  const result = prepass(source, 'flat')
  expect(result).toEqual(greyPicture(9, 9, () => 100))
  expect(source.data[80]).toBe(0)
})

it('removes a one-pixel bump from a straight edge in the flat pre-pass', () => {
  const source = greyPicture(9, 9, (x, y) => (x < 4 || (x === 4 && y === 4) ? 30 : 220))
  expect(prepass(source, 'flat')).toEqual(greyPicture(9, 9, (x) => (x < 4 ? 30 : 220)))
})

it('removes a one-pixel bump from the side of a two-pixel line', () => {
  const isLine = (y: number) => y === 4 || y === 5
  const source = greyPicture(9, 9, (x, y) => (isLine(y) || (x === 4 && y === 3) ? 30 : 220))
  expect(prepass(source, 'flat')).toEqual(greyPicture(9, 9, (_x, y) => (isLine(y) ? 30 : 220)))
})

it('smooths noise with a bilateral filter while keeping a hard edge sharp', () => {
  const source = greyPicture(32, 24, (x, y) => (x < 16 ? 55 : 200) + ((x + y) % 2 ? 8 : -8))
  const result = bilateral(source, 2, 20)
  for (let y = 0; y < 24; y++) {
    expect(Math.abs(result.data[(y * 32 + 15) * 4]! - 55)).toBeLessThan(6)
    expect(Math.abs(result.data[(y * 32 + 16) * 4]! - 200)).toBeLessThan(6)
  }
})

it('mean-shifts an 800 by 800 picture within two seconds of CPU time while preserving two colour regions', () => {
  const source = greyPicture(800, 800, (x, y) => (x < 400 ? 60 : 190) + ((x + y) % 5) - 2)
  const start = process.cpuUsage()
  const result = meanShift(source, 2, 18)
  const { user, system } = process.cpuUsage(start)
  expect(result.data[(400 * 800 + 399) * 4]).toBeCloseTo(60, 0)
  expect(result.data[(400 * 800 + 400) * 4]).toBeCloseTo(190, 0)
  expect((user + system) / 1000).toBeLessThan(2000)
})

it.each(['flat', 'illustration', 'photo', 'lineart'] as const)(
  'keeps transparent pixels and alpha values when preparing %s',
  (kind) => {
    const source = greyPicture(9, 9, () => 130)
    source.data.set([255, 70, 0, 127], 40 * 4)
    source.data[3] = 128
    const result = prepass(source, kind)
    expect([...result.data.subarray(40 * 4, 41 * 4)]).toEqual([255, 70, 0, 127])
    expect(result.data[3]).toBe(128)
    if (kind !== 'lineart')
      expect([...result.data.subarray(39 * 4, 40 * 4)]).toEqual([130, 130, 130, 255])
  },
)

it('evens out the paper in the scanned drawing', () => {
  const source = scene('scan')
  const corrected = flatField(source, 65)
  let count = 0
  let before = 0
  let beforeSquared = 0
  let after = 0
  let afterSquared = 0
  for (let p = 0; p < source.data.length; p += 4) {
    const input = source.data[p]!
    if (input < 170) continue
    const output = corrected.data[p]!
    count++
    before += input
    beforeSquared += input * input
    after += output
    afterSquared += output * output
  }
  const originalDeviation = Math.sqrt(beforeSquared / count - (before / count) ** 2)
  const correctedDeviation = Math.sqrt(afterSquared / count - (after / count) ** 2)
  expect(correctedDeviation).toBeLessThan(originalDeviation * 0.55)
})

it('recovers ink on the flat-fielded scan', () => {
  const corrected = prepass(scene('scan'), 'lineart')
  const mask = adaptiveThreshold(corrected, 0, 15)
  const coverage = mask.reduce((sum, ink) => sum + ink, 0) / mask.length
  expect(coverage).toBeGreaterThan(0.02)
  expect(coverage).toBeLessThan(0.3)
})

it('finds the same ink marks across a lighting gradient', () => {
  const source = greyPicture(128, 64, (x, y) => {
    const paper = 110 + x
    return y >= 8 && y < 56 && (x === 14 || x === 112) ? paper * 0.6 : paper
  })
  const mask = adaptiveThreshold(source, 16, 15)
  expect(mask.reduce((sum, ink) => sum + ink, 0)).toBe(96)
  expect(mask[32 * 128 + 14]).toBe(1)
  expect(mask[32 * 128 + 112]).toBe(1)
})
