// SPDX-License-Identifier: Apache-2.0
// Checks which traced outlines become exact shapes and how paths snap together.
import { expect, test } from 'vitest'
import { fitPerfectShape, fitPolygon, snapLines } from '../src/shapes'
import type { SubPath } from '../src/types'

function polygon(points: number[][], closed = true): SubPath {
  const path: SubPath = points.map(([x, y], i) => ({ type: i === 0 ? 'M' : 'L', x: x!, y: y! }))
  if (closed) path.push({ type: 'Z' })
  return path
}

function ellipse(rx: number, ry: number, rotation = 0, noise = 0): SubPath {
  const angle = (rotation * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const step = Math.PI / 4
  const tangent = (4 / 3) * Math.tan(step / 4)
  const position = (t: number, tangential: number, i: number) => {
    const x = rx * (Math.cos(t) - tangential * Math.sin(t))
    const y = ry * (Math.sin(t) + tangential * Math.cos(t))
    return {
      x: 100 + x * cos - y * sin + noise * Math.sin(i * 2),
      y: 80 + x * sin + y * cos + noise * Math.cos(i * 4),
    }
  }
  const start = position(0, 0, 0)
  const path: SubPath = [{ type: 'M', ...start }]
  for (let i = 0; i < 8; i++) {
    const a = position(i * step, tangent, i * 3 + 1)
    const b = position((i + 1) * step, -tangent, i * 3 + 2)
    const end = i === 7 ? start : position((i + 1) * step, 0, i * 3 + 3)
    path.push({ type: 'C', x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...end })
  }
  path.push({ type: 'Z' })
  return path
}

test('fits a noisy eight-cubic circle with one radius', () => {
  const fit = fitPerfectShape([ellipse(20.3, 20.3, 0, 0.2)], 0.4)
  expect(fit?.type).toBe('ellipse')
  if (fit?.type !== 'ellipse') return
  expect(fit.rx).toBe(fit.ry)
  expect(Math.abs(fit.rx - 20.3)).toBeLessThan(0.3)
  expect(fit.cx).toBeCloseTo(100, 0)
  expect(fit.cy).toBeCloseTo(80, 0)
})

test('fits the axes and 30-degree rotation of an ellipse', () => {
  const fit = fitPerfectShape([ellipse(44, 19, 30)], 0.15)
  expect(fit?.type).toBe('ellipse')
  if (fit?.type !== 'ellipse') return
  expect(fit.rx).toBeCloseTo(44, 1)
  expect(fit.ry).toBeCloseTo(19, 1)
  expect(fit.rotation).toBeCloseTo(30, 1)
})

test('fits a circle just above four pixels across using the cubic outline area', () => {
  const fit = fitPerfectShape([ellipse(2.05, 2.05)], 0.05)
  expect(fit?.type).toBe('ellipse')
  if (fit?.type === 'ellipse') expect(fit.rx).toBeCloseTo(2.05, 2)
})

test('fits a rotated rectangle with split almost-collinear sides', () => {
  const angle = (28 * Math.PI) / 180
  const path = polygon(
    [
      [-32, -18],
      [0, -17.91],
      [32, -18],
      [32, 18],
      [5, 17.93],
      [-32, 18],
    ].map(([x, y]) => [
      66 + x! * Math.cos(angle) - y! * Math.sin(angle),
      97 + x! * Math.sin(angle) + y! * Math.cos(angle),
    ]),
  )
  const fit = fitPerfectShape([path], 0.2)
  expect(fit).toMatchObject({ type: 'rect', r: 0 })
  if (fit?.type !== 'rect') return
  expect(fit.rotation).toBeCloseTo(28, 1)
  // the sides are fitted to the outline's points by least squares: within 0.1 px
  expect(Math.abs(fit.width - 64)).toBeLessThan(0.1)
  expect(Math.abs(fit.height - 36)).toBeLessThan(0.1)
  expect(Math.abs(fit.x + fit.width / 2 - 66)).toBeLessThan(0.1)
  expect(Math.abs(fit.y + fit.height / 2 - 97)).toBeLessThan(0.1)
})

test('aligns a fitted rectangle within one degree to the canvas axes', () => {
  const angle = (89.2 * Math.PI) / 180
  const path = polygon(
    [
      [-20, -10],
      [20, -10],
      [20, 10],
      [-20, 10],
    ].map(([x, y]) => [
      x! * Math.cos(angle) - y! * Math.sin(angle),
      x! * Math.sin(angle) + y! * Math.cos(angle),
    ]),
  )
  expect(fitPerfectShape([path], 0.6)).toMatchObject({ type: 'rect', r: 0, rotation: 0 })
})

test('fits a rounded rectangle with a twelve-pixel corner radius', () => {
  const r = 12
  const control = r * ((4 / 3) * Math.tan(Math.PI / 8))
  const path: SubPath = [
    { type: 'M', x: 12, y: 0 },
    { type: 'L', x: 68, y: 0 },
    { type: 'C', x1: 68 + control, y1: 0, x2: 80, y2: 12 - control, x: 80, y: 12 },
    { type: 'L', x: 80, y: 36 },
    { type: 'C', x1: 80, y1: 36 + control, x2: 68 + control, y2: 48, x: 68, y: 48 },
    { type: 'L', x: 12, y: 48 },
    { type: 'C', x1: 12 - control, y1: 48, x2: 0, y2: 36 + control, x: 0, y: 36 },
    { type: 'L', x: 0, y: 12 },
    { type: 'C', x1: 0, y1: 12 - control, x2: 12 - control, y2: 0, x: 12, y: 0 },
    { type: 'Z' },
  ]
  const fit = fitPerfectShape([path], 0.15)
  expect(fit).toMatchObject({ type: 'rect', x: 0, y: 0, width: 80, height: 48, rotation: 0 })
  if (fit?.type === 'rect') expect(fit.r).toBeCloseTo(12, 1)
})

test('keeps the original outlines of a star and a letter S', () => {
  const star = polygon(
    Array.from({ length: 10 }, (_, i) => {
      const radius = i % 2 === 0 ? 40 : 18
      return [radius * Math.cos((i * Math.PI) / 5), radius * Math.sin((i * Math.PI) / 5)]
    }),
  )
  const letter: SubPath = [
    { type: 'M', x: 43, y: 11 },
    { type: 'C', x1: 0, y1: -17, x2: -21, y2: 34, x: 21, y: 44 },
    { type: 'C', x1: 54, y1: 53, x2: 28, y2: 69, x: 1, y: 51 },
    { type: 'L', x: 0, y: 65 },
    { type: 'C', x1: 44, y1: 92, x2: 71, y2: 41, x: 25, y: 32 },
    { type: 'C', x1: -6, y1: 25, x2: 15, y2: 9, x: 42, y: 24 },
    { type: 'Z' },
  ]
  expect(fitPerfectShape([star], 1)).toBeNull()
  expect(fitPerfectShape([letter], 1)).toBeNull()
})

test('keeps small, open and compound outlines as paths', () => {
  const small = polygon([
    [0, 0],
    [20, 0],
    [20, 3.9],
    [0, 3.9],
  ])
  const open = polygon(
    [
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
    ],
    false,
  )
  expect(fitPerfectShape([small], 1)).toBeNull()
  expect(fitPerfectShape([open], 1)).toBeNull()
  expect(fitPerfectShape([ellipse(20, 20), ellipse(6, 6)], 1)).toBeNull()
})

test('straightens a cubic when both handles stay near and within its chord', () => {
  const start = { type: 'M', x: 0, y: 0 } as const
  const curve = { type: 'C', x1: 2, y1: 2.1, x2: 9, y2: 8.9, x: 12, y: 12 } as const
  expect(snapLines([start, curve], 0.2)).toEqual([start, { type: 'L', x: 12, y: 12 }])
  const overshoot = { ...curve, x1: -0.1, y1: -0.1 }
  expect(snapLines([start, overshoot], 0.2)).toEqual([start, overshoot])
  const endHandles = { type: 'C', x1: 0, y1: 0, x2: 2, y2: 11, x: 2, y: 11 } as const
  expect(snapLines([start, endHandles], 0)).toEqual([start, { type: 'L', x: 2, y: 11 }])
})

test('snaps a 0.8-degree edge horizontally and moves the neighbouring curve endpoint', () => {
  const rise = 20 * Math.tan((0.8 * Math.PI) / 180)
  const curve = { type: 'C', x1: -8, y1: 8, x2: 6, y2: 7, x: 0, y: 0 } as const
  const path: SubPath = [{ type: 'M', x: -9, y: 3 }, curve, { type: 'L', x: 20, y: rise }]
  expect(snapLines(path, 0.2)).toEqual([
    path[0],
    { ...curve, y: rise / 2 },
    { type: 'L', x: 20, y: rise / 2 },
  ])
  expect(snapLines(path, 0.1)).toEqual(path)
})

test('merges consecutive lines whose direction changes by less than one degree', () => {
  const path = polygon(
    [
      [0, 0],
      [10, 8],
      [20, 16.1],
      [20, 25],
    ],
    false,
  )
  expect(snapLines(path, 0.1)).toEqual(
    polygon(
      [
        [0, 0],
        [20, 16.1],
        [20, 25],
      ],
      false,
    ),
  )
})

test('snaps a split tilted edge as a single horizontal line with either winding', () => {
  const a = [0, 0]
  const middle = [10, 0.14]
  const b = [20, 0.28]
  expect(snapLines(polygon([a, middle, b], false), 0.2)).toEqual(
    polygon(
      [
        [0, 0.14],
        [20, 0.14],
      ],
      false,
    ),
  )
  expect(snapLines(polygon([b, middle, a], false), 0.2)).toEqual(
    polygon(
      [
        [20, 0.14],
        [0, 0.14],
      ],
      false,
    ),
  )
})

test('snaps a closed square identically in both directions', () => {
  const a = [0, 0]
  const b = [20, 0.2]
  const c = [20.4, 20]
  const d = [0.2, 20.2]
  const clockwise = snapLines(polygon([a, b, c, d]), 0.3)
  const counterclockwise = snapLines(polygon([a, d, c, b]), 0.3)
  const snapped = [
    [0.1, 0.1],
    [20.2, 0.1],
    [20.2, 20.1],
    [0.1, 20.1],
  ]
  expect(clockwise).toEqual(polygon(snapped))
  const [first, ...rest] = snapped
  expect(counterclockwise).toEqual(polygon([first!, ...rest.reverse()]))
})

test('a star with rounded tips becomes a polygon of ten sharp corners', () => {
  const corners = Array.from({ length: 10 }, (_, i) => {
    const angle = (i * Math.PI) / 5 - Math.PI / 2
    const r = i % 2 ? 60 : 150
    return { x: 400 + r * Math.cos(angle), y: 400 + r * Math.sin(angle) }
  })
  // the outline as a tracer gives it: each tip cut 3 px short by a little curve
  const sub: SubPath = []
  corners.forEach((c, i) => {
    const prev = corners[(i + 9) % 10]!
    const next = corners[(i + 1) % 10]!
    const toward = (p: { x: number; y: number }, d: number) => {
      const l = Math.hypot(p.x - c.x, p.y - c.y)
      return { x: c.x + ((p.x - c.x) * d) / l, y: c.y + ((p.y - c.y) * d) / l }
    }
    const a = toward(prev, 3)
    const b = toward(next, 3)
    sub.push(i === 0 ? { type: 'M', x: a.x, y: a.y } : { type: 'L', x: a.x, y: a.y })
    sub.push({ type: 'C', x1: c.x, y1: c.y, x2: c.x, y2: c.y, x: b.x, y: b.y })
  })
  sub.push({ type: 'Z' })
  const polygon = fitPolygon([sub], 1)
  expect(polygon).not.toBeNull()
  const vertices = polygon!.flatMap((c) => ('x' in c ? [c] : []))
  expect(vertices).toHaveLength(10)
  for (const c of corners)
    expect(Math.min(...vertices.map((v) => Math.hypot(v.x - c.x, v.y - c.y)))).toBeLessThan(0.5)
})

test('a circle is no polygon', () => {
  const sub: SubPath = [{ type: 'M', x: 100, y: 50 }]
  for (let i = 1; i <= 64; i++) {
    const a = (i * Math.PI * 2) / 64
    sub.push({ type: 'L', x: 50 + 50 * Math.cos(a), y: 50 + 50 * Math.sin(a) })
  }
  sub.push({ type: 'Z' })
  expect(fitPolygon([sub], 1)).toBeNull()
})
