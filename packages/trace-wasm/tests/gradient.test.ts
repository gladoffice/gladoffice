// SPDX-License-Identifier: Apache-2.0
// Tests gradient detection against drawn gradients and real raster fixtures.
import { performance } from 'node:perf_hooks'
import { expect, test } from 'vitest'
import { findGradientRegions } from '../src/gradient'
import type { Rgb, Rgba } from '../src/types'
import { fixture } from './png'

function picture(
  width: number,
  height: number,
  pixel: (x: number, y: number) => readonly [number, number, number, number],
): Rgba {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4)
  }
  return { width, height, data }
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

test('a gradient rectangle on white keeps its direction and endpoint colors', () => {
  const start: Rgb = [25, 65, 115]
  const end: Rgb = [170, 190, 225]
  const image = picture(136, 112, (x, y) => {
    if (x < 24 || x > 104 || y < 20 || y > 88) return [255, 255, 255, 255]
    const t = (0.8 * (x - 24) + 0.6 * (y - 20)) / (0.8 * 80 + 0.6 * 68)
    return [...mix(start, end, t), 255]
  })
  const regions = findGradientRegions(image)
  expect(regions).toHaveLength(1)
  const { gradient, mask, color, error } = regions[0]!
  expect(gradient.type).toBe('linear')
  if (gradient.type !== 'linear') throw new Error('Expected a linear gradient')
  expect(gradient.stops).toHaveLength(2)
  const reversed = gradient.x2 < gradient.x1
  const sign = reversed ? -1 : 1
  const angle = Math.atan2(sign * (gradient.y2 - gradient.y1), sign * (gradient.x2 - gradient.x1))
  expect(Math.abs(angle - Math.atan2(0.6, 0.8))).toBeLessThan((3 * Math.PI) / 180)
  const first = gradient.stops[reversed ? 1 : 0]!.color
  const last = gradient.stops[reversed ? 0 : 1]!.color
  for (let c = 0; c < 3; c++) {
    expect(Math.abs(first[c]! - start[c]!)).toBeLessThanOrEqual(4)
    expect(Math.abs(last[c]! - end[c]!)).toBeLessThanOrEqual(4)
    expect(Math.abs(color[c]! - (start[c]! + end[c]!) / 2)).toBeLessThanOrEqual(1)
  }
  expect(mask).toHaveLength(image.width * image.height)
  expect(mask.reduce((sum, value) => sum + value, 0)).toBe(81 * 69)
  expect(mask[20 * image.width + 24]).toBe(1)
  expect(mask[0]).toBe(0)
  expect(error).toBeLessThanOrEqual(4)
})

test('a radial gradient disc keeps its off-center gradient and excludes transparent pixels', () => {
  const cx = 88.3
  const cy = 60.7
  const image = picture(155, 140, (x, y) => {
    const t = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / 56
    const inside = Math.hypot(x + 0.5 - 78, y + 0.5 - 68) <= 42
    return [...mix([240, 215, 115], [75, 85, 25], t), inside ? 255 : 127]
  })
  const regions = findGradientRegions(image)
  expect(regions).toHaveLength(1)
  const { gradient, mask, error } = regions[0]!
  expect(gradient.type).toBe('radial')
  if (gradient.type !== 'radial') throw new Error('Expected a radial gradient')
  expect(Math.hypot(gradient.cx - cx, gradient.cy - cy)).toBeLessThanOrEqual(2)
  expect(error).toBeLessThanOrEqual(4)
  expect(mask[60 * image.width + 88]).toBe(1)
  expect(mask.some((member, i) => member === 1 && image.data[i * 4 + 3]! < 128)).toBe(false)
})

test('a large radial gradient keeps its center within two pixels', () => {
  const cx = 258
  const cy = 322
  const image = picture(800, 800, (x, y) => {
    const t = Math.min(1, Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / 500)
    const inside = Math.hypot(x + 0.5 - 400, y + 0.5 - 400) <= 340
    return [...mix([50, 40, 208], [220, 170, 36], t), inside ? 255 : 0]
  })
  const started = performance.now()
  const regions = findGradientRegions(image)
  const elapsed = performance.now() - started
  expect(regions).toHaveLength(1)
  const { gradient } = regions[0]!
  expect(gradient.type).toBe('radial')
  if (gradient.type !== 'radial') throw new Error('Expected a radial gradient')
  expect(Math.hypot(gradient.cx - cx, gradient.cy - cy)).toBeLessThanOrEqual(2)
  expect(elapsed).toBeLessThan(1500)
})

test('a red to white to blue gradient keeps all three stops', () => {
  const red: Rgb = [230, 20, 20]
  const white: Rgb = [250, 250, 250]
  const blue: Rgb = [20, 30, 230]
  const image = picture(180, 60, (x, y) => {
    if (x < 10 || x > 169 || y < 12 || y >= 48) return [40, 40, 40, 255]
    const t = (x - 10) / 159
    return [...(t <= 0.4 ? mix(red, white, t / 0.4) : mix(white, blue, (t - 0.4) / 0.6)), 255]
  })
  const regions = findGradientRegions(image)
  expect(regions).toHaveLength(1)
  const { gradient } = regions[0]!
  expect(gradient.type).toBe('linear')
  if (gradient.type !== 'linear') throw new Error('Expected a linear gradient')
  expect(gradient.stops).toHaveLength(3)
  const reversed = gradient.x2 < gradient.x1
  const expectedColors = reversed ? [blue, white, red] : [red, white, blue]
  expect(gradient.stops[0]!.offset).toBe(0)
  expect(Math.abs(gradient.stops[1]!.offset - (reversed ? 0.6 : 0.4))).toBeLessThan(0.02)
  expect(gradient.stops[2]!.offset).toBe(1)
  for (const [i, stop] of gradient.stops.entries()) {
    expect(stop.color.every((value, c) => Math.abs(value - expectedColors[i]![c]!) <= 4)).toBe(true)
  }
})

test('a vertical gradient that returns to its starting color keeps its direction', () => {
  const image = picture(80, 181, (_, y) => [25, 220 - Math.abs(y - 90) * 2, 60, 255])
  const regions = findGradientRegions(image)
  expect(regions).toHaveLength(1)
  const { gradient, error } = regions[0]!
  expect(gradient.type).toBe('linear')
  if (gradient.type !== 'linear') throw new Error('Expected a linear gradient')
  expect(Math.abs(gradient.x2 - gradient.x1)).toBeLessThan(1)
  expect(gradient.stops).toEqual([
    { offset: 0, color: [25, 40, 60] },
    { offset: 0.5, color: [25, 220, 60] },
    { offset: 1, color: [25, 40, 60] },
  ])
  expect(error).toBeLessThan(1)
})

test('a five-stop gradient keeps its color changes in order', () => {
  const colors: Rgb[] = [
    [200, 0, 50],
    [255, 255, 255],
    [0, 50, 200],
    [0, 200, 100],
    [230, 25, 30],
  ]
  const image = picture(329, 90, (x) => {
    const segment = Math.min(3, Math.floor(x / 82))
    return [...mix(colors[segment]!, colors[segment + 1]!, x / 82 - segment), 255]
  })
  const regions = findGradientRegions(image)
  expect(regions).toHaveLength(1)
  const { gradient, error } = regions[0]!
  expect(gradient.type).toBe('linear')
  if (gradient.type !== 'linear') throw new Error('Expected a linear gradient')
  expect(gradient.stops).toHaveLength(5)
  expect(error).toBeLessThanOrEqual(4)
  for (const [i, stop] of gradient.stops.entries()) {
    expect(Math.abs(stop.offset - i / 4)).toBeLessThan(0.02)
    expect(stop.color.every((value, c) => Math.abs(value - colors[i]![c]!) <= 4)).toBe(true)
  }
})

test('a small gradient is found when the minimum area is lowered', () => {
  const image = picture(600, 400, (x, y) =>
    x < 32 && y < 12 ? [45 + x * 3, 94, 143, 255] : [255, 255, 255, 255],
  )
  expect(findGradientRegions(image)).toEqual([])
  const regions = findGradientRegions(image, { minArea: 384 })
  expect(regions).toHaveLength(1)
  expect(regions[0]!.mask.reduce((sum, value) => sum + value, 0)).toBe(384)
})

test('a flat color picture has no gradients', () => {
  expect(findGradientRegions(picture(100, 80, () => [31, 87, 149, 255]))).toEqual([])
})

test('a picture made of noise has no gradients', () => {
  let seed = 137
  const image = picture(160, 120, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const noise = (seed >>> 24) % 29
    return [100 + noise, 120 + noise, 140 + noise, 255]
  })
  expect(findGradientRegions(image)).toEqual([])
})

test('a gradient icon keeps its bars as linear gradients', () => {
  const icon = fixture('icon')
  const regions = findGradientRegions(icon)
  const bars = [
    { left: 190, top: 470, right: 280, bottom: 620 },
    { left: 339, top: 430, right: 429, bottom: 620 },
    { left: 488, top: 380, right: 578, bottom: 620 },
  ]
  const matchingBars = bars.filter(({ left, top, right, bottom }) =>
    regions.some(({ gradient, mask }) => {
      if (gradient.type !== 'linear') return false
      let inside = 0
      let outside = 0
      for (let y = 0; y < icon.height; y++) {
        for (let x = 0; x < icon.width; x++) {
          if (!mask[y * icon.width + x]) continue
          if (x >= left && x < right && y >= top && y < bottom) inside++
          else outside++
        }
      }
      const area = (right - left) * (bottom - top)
      return inside >= area * 0.95 && outside < area * 0.01
    }),
  )
  expect(matchingBars.length).toBeGreaterThanOrEqual(2)
  for (const { mask } of regions) {
    expect(
      mask.some((member, p) => {
        const x = p % icon.width
        const y = Math.floor(p / icon.width)
        return member === 1 && (x < 60 || x >= 708 || y < 60 || y >= 708)
      }),
    ).toBe(false)
  }
})

test('the flat logo stays free of gradients', () => {
  expect(findGradientRegions(fixture('logo'))).toEqual([])
})

test('the photo is checked in under 1.5 seconds and only keeps fits within four color levels', () => {
  const photo = fixture('photo')
  const started = performance.now()
  const regions = findGradientRegions(photo)
  expect(performance.now() - started).toBeLessThan(1500)
  for (const { error } of regions) expect(error).toBeLessThanOrEqual(4)
})
