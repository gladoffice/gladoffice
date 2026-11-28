// SPDX-License-Identifier: Apache-2.0
// Verify region cleanup preserves drawing detail and removes isolated noise.
import { expect, it } from 'vitest'
import { dropUnused, mergeSmallRegions, minRegionArea, vote3 } from '../src/regions'
import { NONE, type LabelMap } from '../src/types'

function mapOf(...rows: string[]): LabelMap {
  return {
    width: rows[0]!.length,
    height: rows.length,
    labels: Uint8Array.from(rows.join(''), (cell) => (cell === '.' ? NONE : Number(cell))),
    palette: [
      [0, 0, 0],
      [255, 0, 0],
      [255, 255, 255],
    ],
    scale: 1,
  }
}

it('removes isolated specks on transparency without treating diagonals as connected', () => {
  const map = mapOf('0...', '.0..', '..0.', '....')
  expect(mergeSmallRegions(map, 2).labels).toEqual(mapOf('....', '....', '....', '....').labels)
  expect(map.labels[0]).toBe(0)
})

it('preserves a long one-pixel line and an adjacent large region', () => {
  const line = '0'.repeat(36)
  const grey = '1'.repeat(36)
  const map = mapOf(line, grey, grey, grey)
  expect(mergeSmallRegions(map, 64)).toEqual(map)
})

it('merges into the neighbour of the closest colour, the longest border among equals', () => {
  const source = mapOf('...22', '.0002', '10102', '10002', '11122')
  const result = mergeSmallRegions(source, 2)
  expect(result.labels[12]).toBe(0)
  const competing = mapOf('111122', '110022', '111122')
  expect(mergeSmallRegions(competing, 3).labels).toEqual(mapOf('111122', '111122', '111122').labels)
  // black is closer to red (1) than to white (2), though white shares as long a border
  const separate = mapOf('..222..', '..222..', '1100011', '111.111')
  expect(mergeSmallRegions(separate, 4).labels.slice(16, 19)).toEqual(new Uint8Array([1, 1, 1]))
  // black takes red even where white surrounds it on more sides
  const two = mapOf('2222', '2002', '1111')
  expect(mergeSmallRegions(two, 3).labels.slice(5, 7)).toEqual(new Uint8Array([1, 1]))
})

it('merges a speck into a coloured neighbour even when transparency shares more edges', () => {
  const source = mapOf('.....', '.0...', '.1111')
  expect(mergeSmallRegions(source, 2).labels).toEqual(mapOf('.....', '.1...', '.1111').labels)
})

it('coalesces two tiny neighbouring regions instead of swapping their colours', () => {
  const result = mergeSmallRegions(mapOf('01'), 2)
  expect(result.labels[0]).toBe(result.labels[1])
  expect(result.labels[0]).not.toBe(NONE)
})

it('scales minimum region area with detail and raster area', () => {
  expect(minRegionArea(100, 800, 800)).toBe(2)
  expect(minRegionArea(0, 800, 800)).toBe(640)
  expect(minRegionArea(50, 800, 800)).toBeCloseTo(36, 0)
  expect(minRegionArea(0, 400, 400)).toBe(160)
})

it('votes away isolated colours while keeping transparent pixels transparent', () => {
  const source = mapOf('11111....', '11011..2.', '11111....', '11.11....', '11111....')
  const result = vote3(source)
  expect(result.labels[source.width + 2]).toBe(1)
  expect(result.labels[source.width + 7]).toBe(NONE)
  expect(result.labels[3 * source.width + 2]).toBe(NONE)
  expect(source.labels[source.width + 2]).toBe(0)
})

it('remaps used colours without changing dimensions, scale or transparency', () => {
  const source = { ...mapOf('02.2'), scale: 2 }
  const result = dropUnused(source)
  expect(result).toEqual({
    ...source,
    palette: [source.palette[0], source.palette[2]],
    labels: mapOf('01.1').labels,
  })
  expect(source.labels).toEqual(mapOf('02.2').labels)
})

it('cleans an 800 by 800 drawing within 300 ms of CPU time', () => {
  const width = 800
  const height = 800
  const labels = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const background = x < 400 ? 0 : 1
      labels[y * width + x] = x % 3 === 0 && y % 3 === 0 ? 2 : background
    }
  }
  const map = { ...mapOf('0'), width, height, labels }
  // Warm the large-image loops before measuring the worker's CPU time.
  mergeSmallRegions(map, 12)
  mergeSmallRegions(map, 12)
  const cpuTime = process.threadCpuUsage ?? process.cpuUsage
  const start = cpuTime()
  const result = mergeSmallRegions(map, 12)
  const { user, system } = cpuTime(start)
  expect(result.labels.includes(2)).toBe(false)
  expect(result.labels[0]).toBe(0)
  expect(result.labels.at(-1)).toBe(1)
  expect((user + system) / 1000).toBeLessThan(300)
})

it('a dot beside a large region of its colour stays a mark; the same dot alone merges', () => {
  // an "i": a stem of colour 0 and, two rows above it, its 3 x 3 dot, on colour 2
  const rows = Array.from({ length: 30 }, () => Array(20).fill('2'))
  for (let y = 2; y < 5; y++) for (let x = 8; x < 11; x++) rows[y]![x] = '0'
  for (let y = 7; y < 28; y++) for (let x = 8; x < 11; x++) rows[y]![x] = '0'
  const withStem = mapOf(...rows.map((r) => r.join('')))
  const kept = mergeSmallRegions(withStem, 36, true)
  expect(kept.labels[3 * 20 + 9]).toBe(0)
  // without marks, or without the stem, the dot goes
  expect(mergeSmallRegions(withStem, 36).labels[3 * 20 + 9]).toBe(2)
  for (let y = 7; y < 28; y++) for (let x = 8; x < 11; x++) rows[y]![x] = '2'
  const alone = mergeSmallRegions(mapOf(...rows.map((r) => r.join(''))), 36, true)
  expect(alone.labels[3 * 20 + 9]).toBe(2)
})
