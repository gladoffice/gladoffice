// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ShapeElement } from '../types'
import { createShape } from './factory'
import { inkPoints, inkShape, simplify, touchesInk } from './ink'

const pen = { kind: 'pen', color: '#c00000', width: 4 } as const

describe('ink', () => {
  it('simplifying keeps the corners and drops points on a straight run', () => {
    const line = Array.from({ length: 11 }, (_, i) => ({ x: i * 10, y: 0 }))
    expect(simplify(line, 0.5)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ])
    const corner = [...line, { x: 100, y: 50 }]
    expect(simplify(corner, 0.5)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
    ])
  })

  it('a stroke becomes a stroke-only shape whose path runs through its points', () => {
    const stroke = [
      { x: 100, y: 200 },
      { x: 300, y: 200 },
      { x: 300, y: 300 },
    ]
    const shape = createShape(inkShape(stroke, pen)) as ShapeElement
    expect(shape).toMatchObject({
      ink: true,
      x: 100,
      y: 200,
      width: 200,
      height: 100,
      fill: 'none',
      stroke: '#c00000',
      strokeWidth: 4,
      path: 'M0 0L100 0L100 100',
    })
    expect(inkPoints(shape)).toEqual(stroke)
  })

  it('a highlighter is translucent; a dot still has a box', () => {
    const dot = createShape(
      inkShape([{ x: 50, y: 50 }], { kind: 'highlighter', color: '#ffff00', width: 24 }),
    )
    expect(dot.opacity).toBeLessThan(1)
    expect(dot.width).toBe(1)
    expect(dot.height).toBe(1)
  })

  it('the eraser touches a stroke within its reach, and only ink', () => {
    const shape = createShape(
      inkShape(
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
        pen,
      ),
    )
    expect(touchesInk(shape, { x: 50, y: 8 }, 6)).toBe(true)
    expect(touchesInk(shape, { x: 50, y: 20 }, 6)).toBe(false)
    expect(touchesInk(createShape({ x: 0, y: 0 }), { x: 10, y: 10 }, 6)).toBe(false)
  })
})
