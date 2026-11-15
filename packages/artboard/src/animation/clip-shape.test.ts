// SPDX-License-Identifier: Apache-2.0
// An element's own mask and blend (docs/spec/motion/masks-blend.md, 10.2).
import { describe, expect, it } from 'vitest'
import { cleanClipShape, clipShapeCss, isBlend } from './clip-shape'

describe('clipShape and blend (masks-blend.md 10.2)', () => {
  it('clipShape takes one shape in range and drops anything else', () => {
    const good = [
      { circle: [40, 50, 50] },
      { circle: [0, -100, 200] },
      { ellipse: [60, 30, 25, 75] },
      { inset: [0, 50, 0, 0] },
      { inset: [10, 10, 10, 10], round: 48 },
      { polygon: [0, 0, 60, 0, 40, 100, 0, 100] },
    ]
    for (const s of good) expect(cleanClipShape(s), JSON.stringify(s)).toEqual(s)
    // only the shape's own fields are kept
    expect(cleanClipShape({ circle: [40, 50, 50] })).not.toBe(good[0])
    const bad = [
      null,
      'circle',
      [],
      {},
      { circle: [40, 50] },
      { circle: [201, 50, 50] },
      { circle: [40, 50, 50], inset: [0, 0, 0, 0] },
      { ellipse: [-1, 30, 50, 50] },
      { inset: [0, 0, 0, 101] },
      { inset: [0, 0, 0, 0], round: -1 },
      { circle: [40, 50, 50], round: 4 },
      { polygon: [0, 0, 100, 0] },
      { polygon: Array.from({ length: 34 }, () => 50) },
      { polygon: [0, 0, 100, 0, 50] },
      { polygon: [0, 0, 100, 0, 50, 300] },
      { circle: [40, 50, Number.NaN] },
      { circle: [40, 50, 50], colour: 1 },
    ]
    for (const s of bad) expect(cleanClipShape(s), JSON.stringify(s)).toBeUndefined()
  })

  it('clipShape writes CSS clip-path for each shape', () => {
    expect(clipShapeCss({ circle: [40, 50, 25] })).toBe('circle(40% at 50% 25%)')
    expect(clipShapeCss({ ellipse: [60, 30, 25, 75] })).toBe('ellipse(60% 30% at 25% 75%)')
    expect(clipShapeCss({ inset: [0, 50, 0, 0] })).toBe('inset(0% 50% 0% 0%)')
    expect(clipShapeCss({ inset: [10, 10, 10, 10], round: 48 })).toBe(
      'inset(10% 10% 10% 10% round 48px)',
    )
    expect(clipShapeCss({ polygon: [0, 0, 60, 0, 40, 100] })).toBe(
      'polygon(0% 0%,60% 0%,40% 100%)',
    )
  })

  it('blend takes the listed modes on elements and none on groups', () => {
    for (const mode of ['multiply', 'screen', 'overlay', 'soft-light', 'color-dodge', 'luminosity'])
      expect(isBlend(mode, 'shape'), mode).toBe(true)
    expect(isBlend('normal', 'shape')).toBe(false)
    expect(isBlend('plus-lighter', 'image')).toBe(false)
    expect(isBlend(undefined, 'image')).toBe(false)
    expect(isBlend('screen', 'group')).toBe(false)
  })
})
