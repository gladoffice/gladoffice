// SPDX-License-Identifier: Apache-2.0
// Verifies that adjacent palette bands merge into linear and radial gradients, and that a
// gently shaded large region is fitted as one.
import { expect, it } from 'vitest'
import { expectBudget } from '../../../tools/testing/perf-gate.mjs'
import { mergeRamps } from '../src/gradient'
import { mae } from '../src/metrics'
import { quantize } from '../src/palette'
import { autoSettings, tracePicture } from '../src/pipeline'
import { rasterize } from '../src/raster'
import { mergeSmallRegions, minRegionArea } from '../src/regions'
import { NONE, type Rgb, type Rgba } from '../src/types'
import { testCore } from './core'
import { fixture, REAL, scene } from './png'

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

function rampBands(image: Rgba) {
  const detail = 40
  const map = quantize(image, { colors: 0, detail, palette: null, snapEdges: true })
  return mergeSmallRegions(map, minRegionArea(detail, image.width, image.height))
}

it('a gradient rectangle on white keeps its direction and endpoint colors', () => {
  const start: Rgb = [25, 65, 115]
  const end: Rgb = [170, 190, 225]
  const image = picture(136, 112, (x, y) => {
    if (x < 24 || x > 104 || y < 20 || y > 88) return [255, 255, 255, 255]
    const t = (0.8 * (x - 24) + 0.6 * (y - 20)) / (0.8 * 80 + 0.6 * 68)
    return [...mix(start, end, t), 255]
  })
  const bands = rampBands(image)
  const { map, gradients } = mergeRamps(bands, image)
  expect(gradients.size).toBe(1)
  const label = map.labels[20 * image.width + 24]!
  expect(label).toBe(bands.palette.length)
  const gradient = gradients.get(label)
  if (gradient?.type !== 'linear') throw new Error('Expected a linear gradient on the rectangle')

  const reversed = gradient.x2 < gradient.x1
  const sign = reversed ? -1 : 1
  const angle = Math.atan2(sign * (gradient.y2 - gradient.y1), sign * (gradient.x2 - gradient.x1))
  expect(Math.abs(angle - Math.atan2(0.6, 0.8))).toBeLessThanOrEqual((3 * Math.PI) / 180)
  expect(gradient.stops).toHaveLength(2)
  const first = gradient.stops[reversed ? 1 : 0]!.color
  const last = gradient.stops[reversed ? 0 : 1]!.color
  for (let c = 0; c < 3; c++) {
    expect(Math.abs(first[c]! - start[c]!)).toBeLessThanOrEqual(6)
    expect(Math.abs(last[c]! - end[c]!)).toBeLessThanOrEqual(6)
  }
  const background = map.labels[0]!
  expect(map.palette[background]).toEqual([255, 255, 255])
  const expected = new Uint8Array(map.labels.length).fill(background)
  for (let y = 20; y <= 88; y++) expected.fill(label, y * map.width + 24, y * map.width + 105)
  expect(map.labels).toEqual(expected)
})

it('a radial gradient disc keeps its off-center gradient and excludes transparent pixels', () => {
  const cx = 88.3
  const cy = 60.7
  const image = picture(155, 140, (x, y) => {
    const t = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / 56
    const inside = Math.hypot(x + 0.5 - 78, y + 0.5 - 68) <= 42
    return [...mix([240, 215, 115], [75, 85, 25], t), inside ? 255 : 127]
  })
  const { map, gradients } = mergeRamps(rampBands(image), image)
  expect(gradients.size).toBe(1)
  const label = map.labels[60 * image.width + 88]!
  const gradient = gradients.get(label)
  if (gradient?.type !== 'radial') throw new Error('Expected a radial gradient on the disc')
  expect(Math.hypot(gradient.cx - cx, gradient.cy - cy)).toBeLessThanOrEqual(3)
  // every pixel but a few on the edge (slivers join no ramp)
  const wrong = map.labels.filter(
    (value, p) => value !== (image.data[p * 4 + 3]! >= 128 ? label : NONE),
  ).length
  expect(wrong).toBeLessThan(map.labels.length * 0.01)
})

it('a red to white to blue gradient keeps all three stops', () => {
  const red: Rgb = [230, 20, 20]
  const white: Rgb = [250, 250, 250]
  const blue: Rgb = [20, 30, 230]
  const image = picture(180, 60, (x, y) => {
    if (x < 10 || x > 169 || y < 12 || y >= 48) return [40, 40, 40, 255]
    const t = (x - 10) / 159
    return [...(t <= 0.4 ? mix(red, white, t / 0.4) : mix(white, blue, (t - 0.4) / 0.6)), 255]
  })
  const { map, gradients } = mergeRamps(rampBands(image), image)
  expect(gradients.size).toBe(1)
  const label = map.labels[30 * map.width + 90]!
  const gradient = gradients.get(label)
  if (gradient?.type !== 'linear') throw new Error('Expected a single linear gradient for the ramp')

  expect(gradient.stops.length).toBeGreaterThanOrEqual(3)
  const reversed = gradient.x2 < gradient.x1
  const expected = [
    { offset: 0, color: reversed ? blue : red },
    { offset: reversed ? 0.6 : 0.4, color: white },
    { offset: 1, color: reversed ? red : blue },
  ]
  for (const { offset, color } of expected) {
    expect(
      gradient.stops.some(
        (stop) =>
          Math.abs(stop.offset - offset) <= 0.02 &&
          stop.color.every((value, c) => Math.abs(value - color[c]!) <= 6),
      ),
    ).toBe(true)
  }
  expect(map.labels[30 * map.width + 10]).toBe(label)
  expect(map.labels[30 * map.width + 169]).toBe(label)
  expect(map.labels[0]).not.toBe(label)
})

it('a flat color picture has no gradients', () => {
  const image = picture(100, 80, () => [31, 87, 149, 255])
  const bands = rampBands(image)
  const { map, gradients } = mergeRamps(bands, image)
  expect(gradients.size).toBe(0)
  expect(map.labels).toEqual(bands.labels)
})

it('a picture made of noise has no gradients', () => {
  let seed = 137
  const image = picture(160, 120, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const noise = (seed >>> 24) % 29
    return [100 + noise, 120 + noise, 140 + noise, 255]
  })
  const bands = rampBands(image)
  const { map, gradients } = mergeRamps(bands, image)
  expect(gradients.size).toBe(0)
  expect(map.labels).toEqual(bands.labels)
})

it('a gradient icon keeps its bars as linear gradients', () => {
  const icon = scene('icon')
  const { map, gradients } = mergeRamps(rampBands(icon), icon)
  const bars = [
    { left: 190, top: 470, right: 280, bottom: 620 },
    { left: 339, top: 430, right: 429, bottom: 620 },
    { left: 488, top: 380, right: 578, bottom: 620 },
  ]
  for (const { left, top, right, bottom } of bars) {
    const label = map.labels[((top + bottom) / 2) * map.width + (left + right) / 2]!
    const gradient = gradients.get(label)
    if (gradient?.type !== 'linear')
      throw new Error(`Expected a linear gradient on the bar at x=${left}`)
    const angleFromVertical = Math.atan2(
      Math.abs(gradient.x2 - gradient.x1),
      Math.abs(gradient.y2 - gradient.y1),
    )
    expect(angleFromVertical).toBeLessThanOrEqual((3 * Math.PI) / 180)

    let inside = 0
    let outside = 0
    for (let p = 0; p < map.labels.length; p++) {
      if (map.labels[p] !== label) continue
      const x = p % map.width
      const y = Math.floor(p / map.width)
      if (x >= left && x < right && y >= top && y < bottom) inside++
      else outside++
    }
    const area = (right - left) * (bottom - top)
    expect(inside).toBeGreaterThanOrEqual(area * 0.95)
    expect(outside).toBeLessThan(area * 0.01)
  }

  const orb = map.labels[300 * map.width + 384]!
  const radial = gradients.get(orb)
  if (radial?.type !== 'radial') throw new Error('Expected a radial gradient on the orb')
  // the orb's pixels, but for a few slivers on its edge (they join no ramp)
  const wrong = map.labels.filter((label, p) => {
    const dx = (p % map.width) + 0.5 - 384
    const dy = Math.floor(p / map.width) + 0.5 - 300
    const squaredDistance = dx * dx + dy * dy
    return label === orb ? squaredDistance > 121 ** 2 : squaredDistance < 119 ** 2
  }).length
  expect(wrong).toBeLessThan(Math.PI * 120 * 120 * 0.01)
  // The highlight is above and to the left of the orb's center.
  expect(Math.hypot(radial.cx - 348, radial.cy - 252)).toBeLessThanOrEqual(3)
})

it('the flat logo stays free of gradients', () => {
  const logo = scene('logo')
  const bands = rampBands(logo)
  const { map, gradients } = mergeRamps(bands, logo)
  expect(gradients.size).toBe(0)
  expect(map.labels).toEqual(bands.labels)
})

it.skipIf(!REAL)('merges the photo ramps in under eight seconds (a loaded machine)', () => {
  const photo = fixture('photo')
  const bands = rampBands(photo)
  const start = performance.now()
  const { map, gradients } = mergeRamps(bands, photo)
  const elapsed = performance.now() - start
  const used = new Set(map.labels)
  for (const label of gradients.keys()) {
    expect(label).toBeGreaterThanOrEqual(bands.palette.length)
    expect(label).toBeLessThan(map.palette.length)
    expect(used.has(label)).toBe(true)
  }
  expectBudget(expect, 'photo ramps merged, ms', elapsed, 8000)
})

it('Automatic traces a gently shaded background as one gradient, under its text', async () => {
  // #355c7d to #6c5b7b along the diagonal, with a white bar and disc on it
  const width = 400
  const height = 210
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const t = (x / width + y / height) / 2
      const ink = (x >= 60 && x < 340 && y >= 40 && y < 70) || Math.hypot(x - 200, y - 140) < 30
      data.set(
        ink ? [255, 255, 255, 255] : [53 + 55 * t, 92 - t, 125 - 2 * t, 255].map(Math.round),
        (y * width + x) * 4,
      )
    }
  const picture = { width, height, data }
  const settings = autoSettings(picture)
  expect(settings.gradients).toBe(true)
  const result = await tracePicture(await testCore(), picture, settings)
  expect(result.shapes[0]!.gradient?.type).toBe('linear')
  expect(mae(rasterize(result, width, height), picture)).toBeLessThan(1.5)
})
