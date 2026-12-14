// SPDX-License-Identifier: Apache-2.0
// Checks coverage and SVG drawing semantics in the trace rasteriser.
import { expect, it } from 'vitest'
import { expectBudget } from '../../../tools/testing/perf-gate.mjs'
import { mae } from '../src/metrics'
import { rasterize } from '../src/raster'
import type { Rgba, SubPath, TraceResult, TracedShape } from '../src/types'

function polygon(points: [number, number][]): SubPath {
  const path: SubPath = points.map(([x, y], i) => ({ type: i === 0 ? 'M' : 'L', x, y }))
  path.push({ type: 'Z' })
  return path
}

function rectangle(x1: number, y1: number, x2: number, y2: number, reverse = false): SubPath {
  const points: [number, number][] = [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
  ]
  return polygon(reverse ? points.reverse() : points)
}

function ellipse(cx: number, cy: number, rx: number, ry: number, angle = 0): SubPath {
  const k = (4 / 3) * (Math.SQRT2 - 1)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const point = (x: number, y: number) => ({ x: cx + x * cos - y * sin, y: cy + x * sin + y * cos })
  const path: SubPath = [{ type: 'M', ...point(rx, 0) }]
  for (const [a, b, c, d, x, y] of [
    [rx, k * ry, k * rx, ry, 0, ry],
    [-k * rx, ry, -rx, k * ry, -rx, 0],
    [-rx, -k * ry, -k * rx, -ry, 0, -ry],
    [k * rx, -ry, rx, -k * ry, rx, 0],
  ] as const) {
    const first = point(a, b)
    const second = point(c, d)
    path.push({ type: 'C', x1: first.x, y1: first.y, x2: second.x, y2: second.y, ...point(x, y) })
  }
  path.push({ type: 'Z' })
  return path
}

function draw(shape: Partial<TracedShape>): Rgba {
  return rasterize(
    {
      width: 32,
      height: 32,
      palette: [[0, 0, 0]],
      shapes: [{ color: 0, subpaths: [], ...shape }],
      background: -1,
    },
    32,
    32,
  )
}

function pixel(image: Rgba, x: number, y: number): number[] {
  const start = (y * image.width + x) * 4
  return Array.from(image.data.subarray(start, start + 4))
}

function ink(image: Rgba): number {
  let area = 0
  for (let p = 0; p < image.data.length; p += 4) area += 1 - image.data[p]! / 255
  return area
}

it('covers half of the edge pixels of a rectangle on half-pixel boundaries', () => {
  const image = draw({ subpaths: [rectangle(10.5, 10.5, 20.5, 20.5)] })
  expect(pixel(image, 10, 15)).toEqual([128, 128, 128, 255])
  expect(pixel(image, 15, 20)).toEqual([128, 128, 128, 255])
  expect(pixel(image, 10, 10)).toEqual([191, 191, 191, 255])
  expect(pixel(image, 11, 11)).toEqual([0, 0, 0, 255])
  expect(pixel(image, 21, 21)).toEqual([255, 255, 255, 255])
})

it('covers the area of a circle drawn as four cubics within one percent', () => {
  const r = 11
  const expected = Math.PI * r ** 2
  expect(Math.abs(ink(draw({ subpaths: [ellipse(16, 16, r, r)] })) / expected - 1)).toBeLessThan(
    0.01,
  )
})

it('uses the requested fill rule where a ring crosses itself', () => {
  const ring = polygon([
    [2, 2],
    [18, 2],
    [18, 18],
    [2, 18],
    [2, 2],
    [10, 10],
    [26, 10],
    [26, 26],
    [10, 26],
    [10, 10],
  ])
  expect(pixel(draw({ subpaths: [ring] }), 13, 14)[0]).toBe(0)
  const evenOdd = draw({ subpaths: [ring], evenOdd: true })
  expect(pixel(evenOdd, 13, 14)[0]).toBe(255)
  expect(pixel(evenOdd, 6, 10)[0]).toBe(0)
})

it('leaves a nonzero hole empty when its subpath runs in reverse', () => {
  const image = draw({ subpaths: [rectangle(2, 2, 30, 30), rectangle(8, 8, 24, 24, true)] })
  expect(pixel(image, 4, 4)[0]).toBe(0)
  expect(pixel(image, 15, 15)[0]).toBe(255)
})

it('scales the picture and composites shapes bottom first onto an opaque custom background', () => {
  const result: TraceResult = {
    width: 4,
    height: 2,
    palette: [
      [240, 0, 0],
      [0, 0, 240],
    ],
    shapes: [
      { color: 0, subpaths: [rectangle(-1, 0, 2, 1.5)] },
      { color: 1, subpaths: [rectangle(1.25, 0, 3.25, 1.5)] },
    ],
    background: -1,
  }
  const image = rasterize(result, 8, 4, [0, 240, 0])
  expect(pixel(image, 1, 2)).toEqual([240, 0, 0, 255])
  expect(pixel(image, 2, 2)).toEqual([120, 0, 120, 255])
  expect(pixel(image, 3, 2)).toEqual([0, 0, 240, 255])
  expect(pixel(image, 6, 2)).toEqual([0, 120, 120, 255])
  expect(pixel(image, 3, 3)).toEqual([0, 240, 0, 255])
})

it('interpolates linear gradient stops in sRGB and pads both ends', () => {
  const image = draw({
    subpaths: [rectangle(0, 0, 32, 32)],
    gradient: {
      type: 'linear',
      x1: 4.5,
      y1: 8.5,
      x2: 20.5,
      y2: 8.5,
      stops: [
        { offset: 0, color: [240, 0, 0] },
        { offset: 0.5, color: [0, 120, 0] },
        { offset: 1, color: [0, 0, 240] },
      ],
    },
  })
  expect(pixel(image, 0, 8)).toEqual([240, 0, 0, 255])
  expect(pixel(image, 8, 8)).toEqual([120, 60, 0, 255])
  expect(pixel(image, 12, 16)).toEqual([0, 120, 0, 255])
  expect(pixel(image, 16, 3)).toEqual([0, 60, 120, 255])
  expect(pixel(image, 24, 8)).toEqual([0, 0, 240, 255])
})

it('samples the radial gradient by distance from its centre and pads outside the radius', () => {
  const image = draw({
    subpaths: [rectangle(0, 0, 32, 32)],
    gradient: {
      type: 'radial',
      cx: 12.5,
      cy: 16.5,
      r: 8,
      stops: [
        { offset: 0, color: [0, 0, 0] },
        { offset: 1, color: [240, 120, 60] },
      ],
    },
  })
  expect(pixel(image, 12, 16)).toEqual([0, 0, 0, 255])
  expect(pixel(image, 16, 16)).toEqual([120, 60, 30, 255])
  expect(pixel(image, 12, 12)).toEqual([120, 60, 30, 255])
  expect(pixel(image, 22, 16)).toEqual([240, 120, 60, 255])
})

it('renders a rotated perfect ellipse within half a grey level of its cubic outline', () => {
  const perfect = draw({ shape: { type: 'ellipse', cx: 16, cy: 16, rx: 11, ry: 6, rotation: 31 } })
  const cubic = draw({ subpaths: [ellipse(16, 16, 11, 6, (31 * Math.PI) / 180)] })
  expect(mae(perfect, cubic)).toBeLessThan(0.5)
})

it('rotates a rounded rectangle about its centre and replaces its subpaths', () => {
  const image = draw({
    shape: { type: 'rect', x: 6, y: 10, width: 16, height: 8, r: 3, rotation: 90 },
    subpaths: [rectangle(0, 0, 32, 32)],
  })
  expect(pixel(image, 14, 7)[0]).toBe(0)
  expect(pixel(image, 10, 6)[0]).toBeGreaterThan(230)
  expect(pixel(image, 6, 14)[0]).toBe(255)
  expect(pixel(image, 17, 16)[0]).toBe(0)
})

it('strokes an open line with round caps and covers its expected area', () => {
  const image = draw({
    strokeWidth: 4,
    subpaths: [
      [
        { type: 'M', x: 6, y: 8 },
        { type: 'L', x: 16, y: 8 },
      ],
    ],
  })
  expect(Math.abs(ink(image) - (10 * 4 + Math.PI * 4))).toBeLessThan(1)
  expect(pixel(image, 4, 7)[0]).toBeLessThan(80)
  expect(pixel(image, 16, 7)[0]).toBe(0)
  expect(pixel(image, 4, 5)[0]).toBe(255)
})

it('rounds stroke joins and closes a centreline ring without filling it', () => {
  const image = draw({ strokeWidth: 4, subpaths: [rectangle(8, 8, 22, 22)] })
  expect(pixel(image, 8, 15)[0]).toBe(0)
  expect(pixel(image, 15, 15)[0]).toBe(255)
  expect(pixel(image, 6, 6)[0]).toBeGreaterThan(100)
  expect(pixel(image, 6, 6)[0]).toBeLessThan(255)
})

it('rasterises ten thousand cubics at 800 by 800 in under one second', () => {
  const shapes: TracedShape[] = []
  for (let y = 8; y < 800; y += 16) {
    for (let x = 8; x < 800; x += 16) shapes.push({ color: 0, subpaths: [ellipse(x, y, 6.5, 6.5)] })
  }
  const start = performance.now()
  const image = rasterize(
    { width: 800, height: 800, palette: [[0, 0, 0]], shapes, background: -1 },
    800,
    800,
  )
  expectBudget(expect, 'ten thousand cubics, ms', performance.now() - start, 1_000)
  expect(pixel(image, 792, 792)[0]).toBe(0)
  expect(pixel(image, 783, 783)[0]).toBe(255)
})
