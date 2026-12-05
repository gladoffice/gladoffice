// SPDX-License-Identifier: Apache-2.0
// Where CSS sets a line's baseline (src/css-baseline.ts).
import { describe, expect, it } from 'vitest'
import { baselineInLine, fontExtents } from '../src/css-baseline'

describe('css baseline', () => {
  it('the baseline is half the leading plus the ascent below the line top', () => {
    // a 10 px font (8 above, 2 below) in a 12.5 px line: 1.25 px of half-leading
    expect(baselineInLine(12.5, { ascent: 8, descent: 2 })).toBeCloseTo(9.25)
    // a line as tall as the font's cell: no leading
    expect(baselineInLine(10, { ascent: 8, descent: 2 })).toBe(8)
  })

  it('a canvas without font metrics gives 0.8 and 0.2 em', () => {
    const c = { measureText: () => ({ width: 0 }) } as unknown as CanvasRenderingContext2D
    expect(fontExtents(c, 20)).toEqual({ ascent: 16, descent: 4 })
  })
})
