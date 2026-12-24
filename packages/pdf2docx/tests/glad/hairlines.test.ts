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

describe('detectVectorRegions: hairlines', () => {
  it('leaves a small table with the half-point borders Word fills as text', () => {
    const columns = [66, 405, 518]
    const borders = [274, 260, 246].flatMap((y, row) =>
      columns.flatMap((x, col) => [
        bar(x, y, 0.48, 0.48),
        ...(col < 2 ? [bar(x + 0.48, y, columns[col + 1]! - x - 0.48, 0.48)] : []),
        ...(row < 2 ? [bar(x, y - 13.5, 0.48, 13.5)] : []),
      ]),
    )
    expect(detectVectorRegions(borders, cells, PAGE)).toEqual([])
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
