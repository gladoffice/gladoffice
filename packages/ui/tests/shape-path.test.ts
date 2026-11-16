// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { arrowHeadD, polygonPathD, primitiveShapePathD } from '../src/shape-path'

describe('shape path primitives', () => {
  it('closes a polygon and rounds to two decimals', () => {
    expect(polygonPathD([0, 0, 10.004, 0, 5, 7.3333])).toBe('M 0 0 L 10 0 L 5 7.33 Z')
  })

  it('draws an open arrowhead pointing away from the start', () => {
    expect(arrowHeadD(0, 0, 10, 0, 5)).toBe('M 5 3 L 10 0 L 5 -3')
  })

  it('covers the presets the geometry channels leave out', () => {
    expect(primitiveShapePathD('rect', 10, 20, false)).toBe('M 0 0 L 10 0 L 10 20 L 0 20 Z')
    expect(primitiveShapePathD('flowChartProcess', 10, 20, false)).toBe(
      primitiveShapePathD('rect', 10, 20, false),
    )
    // Alternate Process is a rounded rectangle, not a pill like Terminator
    expect(primitiveShapePathD('flowChartAlternateProcess', 60, 30, false)).toBe(
      primitiveShapePathD('roundRect', 60, 30, false),
    )
    expect(primitiveShapePathD('roundRect', 60, 30, false)).toContain('M 5 0 L 55 0 A 5 5')
    expect(primitiveShapePathD('flowChartTerminator', 60, 30, true)).toContain(
      'M 15 0 L 45 0 A 15 15',
    )
    expect(primitiveShapePathD('ellipse', 40, 20, false)).toBe(
      'M 0 10 A 20 10 0 1 1 40 10 A 20 10 0 1 1 0 10 Z',
    )
    expect(primitiveShapePathD('heart', 40, 20, false)).toBeNull()
  })
})
