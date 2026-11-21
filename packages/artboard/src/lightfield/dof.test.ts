// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { blurSplit, bokehOf, circleOfConfusion, SOFT_COC, verySoftCoc } from './dof'

describe('depth of field', () => {
  it('the circle of confusion is 0 at the focus and grows away from it, faster in front', () => {
    expect(circleOfConfusion(1400, 1400, 30)).toBe(0)
    expect(circleOfConfusion(5000, 1400, 0)).toBe(0)
    // far behind the focus it tends to the aperture
    expect(circleOfConfusion(1e6, 1400, 30)).toBeCloseTo(30, 1)
    expect(circleOfConfusion(2800, 1400, 30)).toBeCloseTo(15)
    // as far in front as behind blurs more
    expect(circleOfConfusion(700, 1400, 30)).toBeCloseTo(30)
    expect(circleOfConfusion(700, 1400, 30)).toBeGreaterThan(circleOfConfusion(2100, 1400, 30))
  })

  it('a piece between two blur classes is split by weight, and only near the middle', () => {
    const vs = verySoftCoc(30)
    expect(vs).toBe(21)
    expect(verySoftCoc(2)).toBe(18)
    expect(verySoftCoc(1000)).toBe(64)
    expect(blurSplit(0, vs)).toEqual([0, 0])
    expect(blurSplit(SOFT_COC * 0.2, vs)).toEqual([0, 0])
    expect(blurSplit(SOFT_COC * 0.5, vs)).toEqual([0, 0.5])
    expect(blurSplit(SOFT_COC * 0.9, vs)).toEqual([1, 0])
    expect(blurSplit(SOFT_COC, vs)).toEqual([1, 0])
    expect(blurSplit((SOFT_COC + vs) / 2, vs)).toEqual([1, 0.5])
    expect(blurSplit(vs, vs)).toEqual([2, 0])
    expect(blurSplit(500, vs)).toEqual([2, 0])
    // the weights move continuously: no class jumps as the focus moves
    let last = 0
    for (let c = 0; c <= vs; c += 0.01) {
      const [lo, t] = blurSplit(c, vs)
      const pos = lo + t
      expect(pos).toBeGreaterThanOrEqual(last - 1e-9)
      expect(pos - last).toBeLessThan(0.01)
      last = pos
    }
  })

  it('an out-of-focus speck becomes a bokeh sprite that keeps its light', () => {
    expect(bokehOf(4, 1, 0.5)).toBeNull()
    const [d, a] = bokehOf(4, 60, 0.5)!
    expect(d).toBeCloseTo(Math.hypot(4, 60))
    // the sprite's light (alpha × its mean coverage × area) is the square's
    const [d2, a2] = bokehOf(4, 120, 0.5)!
    expect(a * d * d).toBeCloseTo(a2 * d2 * d2)
    expect(a).toBeLessThan(0.5)
    // never brighter than alpha 1
    expect(bokehOf(40, 2, 1)![1]).toBe(1)
  })
})
