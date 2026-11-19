// SPDX-License-Identifier: Apache-2.0
// An element's own mask and blend (docs/spec/motion/masks-blend.md, 10.2).
import { describe, expect, it } from 'vitest'
import type { CanvasElement } from '../types'
import { createImage, createLine, createShape, createText } from '../utils/factory'
import { canvasBlend, cleanClipShape, clipOutset, clipShapeCss, isBlend } from './clip-shape'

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
    // an element with an outset: in its margin box, the box grown by the outset (10.2)
    expect(clipShapeCss({ inset: [0, 50, 0, 0] }, true)).toBe('inset(0% 50% 0% 0%) margin-box')
  })

  it('blend takes the listed modes on elements and none on groups', () => {
    for (const mode of ['multiply', 'screen', 'overlay', 'soft-light', 'color-dodge', 'luminosity'])
      expect(isBlend(mode, 'shape'), mode).toBe(true)
    expect(isBlend('normal', 'shape')).toBe(false)
    expect(isBlend('lighter', 'image')).toBe(false)
    expect(isBlend(undefined, 'image')).toBe(false)
    expect(isBlend('screen', 'group')).toBe(false)
  })

  it('the outset is the largest of half the stroke, the glow and an outer shadow; a group has none', () => {
    expect(clipOutset(createShape())).toBe(0)
    expect(clipOutset(createShape({ stroke: '#000', strokeWidth: 6 }))).toBe(3)
    // no stroke colour: nothing drawn
    expect(clipOutset(createShape({ stroke: 'transparent', strokeWidth: 6 }))).toBe(0)
    expect(clipOutset(createShape({ glow: { color: '#f00', size: 12 } }))).toBe(12)
    // a line: half its stroke, its glow (video gaps, 2026-11-18)
    expect(clipOutset(createLine({ strokeWidth: 6 }))).toBe(3)
    expect(clipOutset(createLine({ glow: { color: '#f00', size: 12 } }))).toBe(12)
    expect(
      clipOutset(createShape({ shadow: { x: 4, y: -9, blur: 10, color: '#0008' }, strokeWidth: 0 })),
    ).toBe(19)
    // an inner shadow stays inside
    expect(clipOutset(createImage({ shadow: { x: 4, y: 4, blur: 10, color: '#000', inner: true } }))).toBe(0)
    expect(clipOutset(createText({ shadow: { x: 2, y: 2, blur: 3.2, color: '#000' } }))).toBe(6)
    expect(
      clipOutset(
        createShape({ stroke: '#000', strokeWidth: 30, glow: { color: '#f00', size: 12 } }),
      ),
    ).toBe(15)
    const group = { type: 'group', children: [], glow: { color: '#f00', size: 12 } }
    expect(clipOutset(group as unknown as CanvasElement)).toBe(0)
  })

  it('plus-lighter is a blend mode, drawn as canvas lighter', () => {
    expect(isBlend('plus-lighter', 'shape')).toBe(true)
    expect(isBlend('plus-lighter', 'group')).toBe(false)
    expect(canvasBlend('plus-lighter')).toBe('lighter')
    expect(canvasBlend('screen')).toBe('screen')
  })
})
