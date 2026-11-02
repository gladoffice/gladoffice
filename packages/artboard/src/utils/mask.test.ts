// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { isShapeId } from '../data/shapes'
import { createImage } from './factory'
import { imageMask, MASKS, maskChoice, maskClipPath, maskOutline, roundedRadius } from './mask'

describe('pictures cut to a shape', () => {
  it("a mask shape is drawn at the picture's pixel size, with the aspect-aware outline", () => {
    expect(maskOutline({ mask: 'rect', width: 200, height: 100 })?.d).toBe('M0 0H200V100H0Z')
    // a pill's ends stay half circles: radius 50 px both ways in a 200 × 100 box
    expect(maskOutline({ mask: 'pill', width: 200, height: 100 })?.d).toMatch(/A50 50 /)
    // an arch's top stays a half circle in a tall box: radius 100 px both ways
    const arch = maskOutline({ mask: 'arch', width: 200, height: 400 })!.d
    expect(arch).toBe('M0 400V100A100 100 0 0 1 200 100V400Z')
    // and a half ellipse when the box is too low for a half circle
    expect(maskOutline({ mask: 'arch', width: 400, height: 100 })!.d).toBe(
      'M0 100V100A200 100 0 0 1 400 100V100Z',
    )
    // a static outline stretches with the box
    expect(maskOutline({ mask: 'diamond', width: 300, height: 100 })!.d).toMatch(/^M150 0L300 50/)
    expect(maskClipPath({ d: 'M0 0H1Z' })).toBe('path("M0 0H1Z")')
    expect(maskClipPath({ d: 'M0 0H1Z', fillRule: 'evenodd' })).toBe('path(evenodd, "M0 0H1Z")')
  })

  it('a picture cut to a rounded rectangle has circular corners', () => {
    // 600 × 100: 12 px corners both ways, not 72 × 12 px ellipses
    expect(maskOutline({ mask: 'rounded-rect', width: 600, height: 100 })!.d).toBe(
      'M12 0H588A12 12 0 0 1 600 12V88A12 12 0 0 1 588 100H12A12 12 0 0 1 0 88V12A12 12 0 0 1 12 0Z',
    )
    expect(maskOutline({ mask: 'rounded-rect', width: 100, height: 600 })!.d).toMatch(/A12 12 /)
    // the menu's radius is the same corner
    expect(roundedRadius({ width: 600, height: 100 })).toBe(12)
    expect(roundedRadius({ width: 250, height: 250 })).toBe(30)
  })

  it('a known mask wins over the radius and an unknown one is ignored', () => {
    const el = createImage({ src: '', width: 300, height: 200 })
    el.radius = 'circle'
    el.mask = 'heart'
    expect(imageMask(el)).toBe('heart')
    expect(maskChoice(el)).toBe('heart')
    expect(maskOutline(el)).not.toBeNull()
    el.mask = 'no-such-shape'
    expect(imageMask(el)).toBeUndefined()
    expect(maskOutline(el)).toBeNull()
    expect(maskChoice(el)).toBe('circle')
    delete el.mask
    el.radius = 12
    expect(maskChoice(el)).toBe('rounded-rect')
    el.radius = 0
    expect(maskChoice(el)).toBeUndefined()
  })

  it('the menu offers library shapes only', () => {
    for (const id of MASKS) expect(isShapeId(id), id).toBe(true)
  })
})
