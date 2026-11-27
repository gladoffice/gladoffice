// SPDX-License-Identifier: Apache-2.0
// Checks that supersampled labels recover raster edges and preserve thin features.
import { expect, test } from 'vitest'
import { refineLabels } from '../src/subpixel'
import { NONE, type LabelMap, type Rgb, type Rgba } from '../src/types'
import { fixture } from './png'

function measure(map: LabelMap, label: number) {
  let area = 0
  let x = 0
  let y = 0
  for (let i = 0; i < map.labels.length; i++) {
    if (map.labels[i] !== label) continue
    area++
    x += (i % map.width) + 0.5
    y += Math.floor(i / map.width) + 0.5
  }
  return { area: area / map.scale ** 2, x: x / area / map.scale, y: y / area / map.scale }
}

test('recovers the area and centroid of an antialiased disc', () => {
  const radius = 20.3
  const cx = 50.37
  const cy = 49.81
  const width = 100
  const height = 100
  const data = new Uint8ClampedArray(width * height * 4)
  const labels = new Uint8Array(width * height)
  const palette: Rgb[] = [
    [210, 30, 70],
    [25, 150, 230],
  ]
  const map = { width, height, labels, palette, scale: 1 }
  const samples = 64
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      let coverage = Number(distance < radius)
      if (Math.abs(distance - radius) <= Math.SQRT1_2) {
        let inside = 0
        for (let sy = 0; sy < samples; sy++) {
          for (let sx = 0; sx < samples; sx++) {
            const dx = x + (sx + 0.5) / samples - cx
            const dy = y + (sy + 0.5) / samples - cy
            if (dx * dx + dy * dy <= radius * radius) inside++
          }
        }
        coverage = inside / samples ** 2
      }
      const index = y * width + x
      labels[index] = coverage >= 0.5 ? 0 : 1
      for (let channel = 0; channel < 3; channel++) {
        data[index * 4 + channel] =
          palette[0]![channel]! * coverage + palette[1]![channel]! * (1 - coverage)
      }
      data[index * 4 + 3] = 255
    }
  }

  const defaultRefined = measure(refineLabels(map, { width, height, data }), 0)
  expect(Math.abs(defaultRefined.area / (Math.PI * radius ** 2) - 1)).toBeLessThan(0.01)
  expect(Math.hypot(defaultRefined.x - cx, defaultRefined.y - cy)).toBeLessThan(0.1)

  const factor = 4
  const refined = refineLabels(map, { width, height, data }, factor)
  expect(refined).toMatchObject({ width: width * factor, height: height * factor, scale: factor })
  expect(refined.palette).toBe(palette)
  const area = Math.PI * radius ** 2
  const before = measure(map, 0)
  const after = measure(refined, 0)
  const areaError = Math.abs(after.area - area)
  const centroidError = Math.hypot(after.x - cx, after.y - cy)
  expect(areaError / area).toBeLessThan(0.01)
  expect(centroidError).toBeLessThan(0.1)
  expect(areaError).toBeLessThan(Math.abs(before.area - area) * 0.85)
  expect(centroidError).toBeLessThan(Math.hypot(before.x - cx, before.y - cy) * 0.85)
})

function alphaMap(rows: number[][]): [LabelMap, Rgba] {
  const width = rows[0]!.length
  const height = rows.length
  const alpha = rows.flat()
  const labels = Uint8Array.from(alpha, (value) => (value < 128 ? NONE : 0))
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < alpha.length; i++) data.set([20, 100, 180, alpha[i]!], i * 4)
  return [
    { width, height, labels, palette: [[20, 100, 180]], scale: 1 },
    { width, height, data },
  ]
}

test('keeps an antialiased one-pixel line when every interpolated sample would erase it', () => {
  const [map, picture] = alphaMap([
    [0, 0, 0, 0, 0],
    [128, 128, 128, 128, 128],
    [0, 0, 0, 0, 0],
  ])
  const refined = refineLabels(map, picture)
  for (let x = 0; x < map.width; x++) {
    expect(refined.labels[3 * refined.width + 2 * x + 1]).toBe(0)
  }
  expect(measure(refined, 0).area).toBe(map.width / 4)
})

test('uses alpha coverage to move a colour boundary against transparency', () => {
  const [map, picture] = alphaMap([[0, 120, 255, 255, 255]])
  const refined = refineLabels(map, picture)
  expect([...refined.labels]).toEqual([
    NONE,
    NONE,
    NONE,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    NONE,
    NONE,
    NONE,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ])
})

test('lets transparency compete across pixels given the same colour by quantisation', () => {
  const [map, picture] = alphaMap([[0, 25, 25, 0]])
  map.labels.set([0, 0], 1)
  const refined = refineLabels(map, picture)
  expect([...refined.labels.subarray(0, refined.width)]).toEqual(Array(8).fill(NONE))
  expect([...refined.labels.subarray(refined.width)]).toEqual([
    NONE,
    NONE,
    NONE,
    0,
    NONE,
    0,
    NONE,
    NONE,
  ])
})

test('keeps each logo colour area within two percent', () => {
  const picture = fixture('logo')
  const { width, height, data } = picture
  const palette: Rgb[] = [
    [22, 40, 76],
    [244, 239, 230],
    [255, 200, 61],
    [232, 85, 45],
    [47, 183, 164],
  ]
  const labels = new Uint8Array(width * height)
  for (let i = 0; i < labels.length; i++) {
    let best = NONE
    let distance = Infinity
    if (data[i * 4 + 3]! >= 128) {
      for (let label = 0; label < palette.length; label++) {
        const [r, g, b] = palette[label]!
        const next = Math.max(
          Math.abs(r - data[i * 4]!),
          Math.abs(g - data[i * 4 + 1]!),
          Math.abs(b - data[i * 4 + 2]!),
        )
        if (next < distance) {
          best = label
          distance = next
        }
      }
    }
    labels[i] = best
  }

  const map = { width, height, labels, palette, scale: 1 }
  const refined = refineLabels(map, picture)
  for (let label = 0; label < palette.length; label++) {
    const { area } = measure(map, label)
    expect(Math.abs(measure(refined, label).area - area) / area).toBeLessThan(0.02)
  }
})
