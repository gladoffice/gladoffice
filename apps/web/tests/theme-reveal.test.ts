// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { revealPercent, revealRadius, transformOffset } from '../src/lib/theme-reveal'

describe('theme reveal', () => {
  it('the reveal circle reaches the farthest corner', () => {
    // from the top-right corner of a 1000 × 600 window, the bottom-left corner is farthest
    expect(revealRadius(1000, 0, 1000, 600)).toBe(Math.ceil(Math.hypot(1000, 600)))
    expect(revealRadius(500, 300, 1000, 600)).toBe(Math.ceil(Math.hypot(500, 300)))
    // CSS resolves a circle() percentage against the diagonal over √2
    expect(revealPercent(Math.hypot(1000, 600) / Math.SQRT2, 1000, 600)).toBeCloseTo(100)
  })

  it('reads the translation of a computed transform', () => {
    expect(transformOffset('matrix(1, 0, 0, 1, 40, 12)')).toEqual([40, 12])
    expect(transformOffset('matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 7, 9, 0, 1)')).toEqual([
      7, 9,
    ])
    expect(transformOffset('none')).toBeNull()
  })
})
