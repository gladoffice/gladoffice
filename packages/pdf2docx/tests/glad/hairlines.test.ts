// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { detectVectorRegions } from '../../src/analyze'
import type { RawPath } from '../../src/ir'
import { mkText } from '../helpers/chars'

const PAGE = { x0: 0, y0: 0, x1: 612, y1: 792 }

const fill = (points: [number, number][]): RawPath => ({
  subpaths: [{ points: points.map(([x, y]) => ({ x, y })), closed: true, hasCurves: false }],
  filled: true,
  stroked: false,
  fillColor: '000000',
  strokeColor: '000000',
  strokeWidth: 1,
})
const bar = (x: number, y: number, w: number, h: number): RawPath =>
  fill([
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ])

const cells = ['Item', 'Price', 'apples', '$20'].flatMap(
  (text, i) => mkText(text, i % 2 ? 409 : 72, { y: i < 2 ? 264 : 250, fontSize: 11 }).chars,
)

const columns = [66, 405, 518]
const ruled = (top: number, height: number) =>
  [0, 1, 2].flatMap((row) =>
    columns.flatMap((x, col) => {
      const y = top - row * (height + 0.48)
      return [
        bar(x, y, 0.48, 0.48),
        ...(col < 2 ? [bar(x + 0.48, y, columns[col + 1]! - x - 0.48, 0.48)] : []),
        ...(row < 2 ? [bar(x, y - height, 0.48, height)] : []),
      ]
    }),
  )
const borders = ruled(274, 13.5)

describe('detectVectorRegions: hairlines', () => {
  it('leaves a small table with the half-point borders Word fills as text', () => {
    expect(detectVectorRegions(borders, cells, PAGE)).toEqual([])
  })

  it('keeps the picture of such a table where something is drawn in it, such as a tick', () => {
    const tick = (x: number, y: number) =>
      fill([
        [x, y],
        [x + 3, y - 5],
        [x + 10, y + 4],
        [x + 3, y - 3],
      ])
    expect(detectVectorRegions([...borders, tick(440, 254)], cells, PAGE)).toHaveLength(1)
    // far from every border
    expect(detectVectorRegions([...ruled(400, 120), tick(230, 340)], cells, PAGE)).toHaveLength(1)
  })

  it('still draws a diagram of slanted fills', () => {
    const wedges = Array.from({ length: 8 }, (_, i) =>
      fill([
        [100 + i * 20, 400],
        [115 + i * 20, 460],
        [118 + i * 20, 460],
      ]),
    )
    expect(detectVectorRegions(wedges, [], PAGE)).toHaveLength(1)
  })
})
