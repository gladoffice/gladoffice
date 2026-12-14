// SPDX-License-Identifier: Apache-2.0
// Tests that binary ink traces to open strokes and closed loops.
import { expect, test } from 'vitest'
import { expectBudget } from '../../../tools/testing/perf-gate.mjs'
import { centerlines } from '../src/centerline'
import { scene } from './png'

function ink(width: number, height: number, contains: (x: number, y: number) => boolean) {
  return Uint8Array.from({ length: width * height }, (_, i) =>
    Number(contains(i % width, Math.floor(i / width))),
  )
}

test('A seven-pixel horizontal bar traces to one open stroke along its middle', () => {
  const mask = ink(80, 40, (x, y) => x >= 7 && x < 73 && y >= 14 && y <= 20)
  const { subpaths, strokeWidth } = centerlines(mask, 80, 40)
  expect(strokeWidth).toBeGreaterThanOrEqual(6)
  expect(strokeWidth).toBeLessThanOrEqual(8)
  expect(subpaths).toHaveLength(1)
  const [path] = subpaths
  expect(path).toEqual([
    { type: 'M', x: expect.any(Number), y: 17.5 },
    { type: 'L', x: expect.any(Number), y: 17.5 },
  ])
  const xs = path!.flatMap((command) => ('x' in command ? [command.x] : []))
  expect(Math.min(...xs)).toBeLessThan(12)
  expect(Math.max(...xs)).toBeGreaterThan(68)
  expect(xs.every((x) => x % 1 === 0.5)).toBe(true)
})

test('A ring traces to one closed curved stroke', () => {
  const mask = ink(96, 96, (x, y) => Math.abs(Math.hypot(x - 48, y - 48) - 29) <= 3.5)
  const { subpaths } = centerlines(mask, 96, 96)
  expect(subpaths).toHaveLength(1)
  expect(subpaths[0]!.at(-1)).toEqual({ type: 'Z' })
  expect(subpaths[0]!.some((command) => command.type === 'C')).toBe(true)
  const smooth = centerlines(mask, 96, 96, { smoothness: 100 })
  const detailed = centerlines(mask, 96, 96, { smoothness: 0 })
  expect(smooth.subpaths[0]!.length).toBeLessThan(detailed.subpaths[0]!.length)
})

test('The arms of a thick X join into two open strokes across the crossing', () => {
  const mask = ink(81, 81, (x, y) => {
    const dx = x - 40
    const dy = y - 40
    return (
      Math.max(Math.abs(dx), Math.abs(dy)) <= 31 &&
      (Math.abs(dx - dy) <= 4 || Math.abs(dx + dy) <= 4)
    )
  })
  const { subpaths } = centerlines(mask, 81, 81)
  expect(subpaths).toHaveLength(2)
  const slopes = subpaths.map((path) => {
    const start = path[0]!
    const end = path.at(-1)!
    if (start.type !== 'M' || end.type === 'Z') throw new Error('Expected an open stroke')
    expect(Math.abs(end.x - start.x)).toBeGreaterThan(50)
    expect(Math.abs(end.y - start.y)).toBeGreaterThan(50)
    return Math.sign((end.x - start.x) * (end.y - start.y))
  })
  expect(slopes.sort()).toEqual([-1, 1])
})

test('An off-axis crossing pairs the arms of each original stroke', () => {
  const angle = Math.PI / 18
  const mask = ink(81, 81, (x, y) => {
    const dx = x - 40
    const dy = y - 40
    const across = Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle))
    const along = Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle))
    return (across <= 3 && along <= 32) || (across <= 32 && along <= 3)
  })
  const { subpaths } = centerlines(mask, 81, 81)
  expect(subpaths).toHaveLength(2)
  const spans = subpaths.map((path) => {
    const start = path[0]!
    const end = path.at(-1)!
    if (start.type !== 'M' || end.type === 'Z') throw new Error('Expected an open stroke')
    const dx = Math.abs(end.x - start.x)
    const dy = Math.abs(end.y - start.y)
    expect(Math.min(dx, dy)).toBeLessThan(15)
    expect(Math.max(dx, dy)).toBeGreaterThan(50)
    return dx > dy
  })
  expect(spans).toContain(true)
  expect(spans).toContain(false)
})

test('An L keeps a sharp corner where its two legs meet', () => {
  const mask = ink(
    80,
    80,
    (x, y) =>
      (x >= 12 && x <= 18 && y >= 8 && y <= 65) || (x >= 12 && x <= 71 && y >= 59 && y <= 65),
  )
  const { subpaths } = centerlines(mask, 80, 80, { smoothness: 100 })
  expect(subpaths).toHaveLength(1)
  const path = subpaths[0]!
  const corner = path.findIndex(
    (command) =>
      'x' in command && Math.abs(command.x - 15.5) <= 2 && Math.abs(command.y - 62.5) <= 2,
  )
  expect(corner).toBeGreaterThan(0)
  expect(corner).toBeLessThan(path.length - 1)
  const incoming = path[corner]!
  const outgoing = path[corner + 1]!
  if (incoming.type !== 'C' || outgoing.type !== 'C') throw new Error('Expected two fitted legs')
  expect(Math.abs(incoming.x - incoming.x2)).toBeLessThan(1)
  expect(Math.abs(outgoing.y1 - incoming.y)).toBeLessThan(1)
})

test('Tiny spurs from a noisy edge leave a single centre stroke', () => {
  const mask = ink(
    100,
    40,
    (x, y) =>
      (x >= 8 && x <= 91 && y >= 17 && y <= 23) ||
      ([25, 47, 69].some((bump) => Math.abs(x - bump) <= 1) && y >= 12 && y < 17),
  )
  const { subpaths } = centerlines(mask, 100, 40)
  expect(subpaths).toHaveLength(1)
  for (const command of subpaths[0]!) {
    expect(command.type).not.toBe('Z')
    if ('y' in command) expect(Math.abs(command.y - 20.5)).toBeLessThanOrEqual(1)
  }
})

test('The thresholded scan traces within one second with a plausible stroke width', () => {
  const { width, height, data } = scene('scan')
  const mask = Uint8Array.from({ length: width * height }, (_, i) => Number(data[4 * i]! < 128))
  const started = performance.now()
  const { subpaths, strokeWidth } = centerlines(mask, width, height)
  expectBudget(expect, 'centerlines of the scan, ms', performance.now() - started, 1000)
  expect(subpaths.length).toBeGreaterThan(1)
  expect(strokeWidth).toBeGreaterThanOrEqual(1)
  expect(strokeWidth).toBeLessThanOrEqual(10)
})
