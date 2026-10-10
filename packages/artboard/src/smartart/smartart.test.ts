// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { SMARTART_LAYOUTS, smartArt } from './smartart'

describe('SmartArt', () => {
  it('every layout is a group of shapes with text in its box', () => {
    for (const { id } of SMARTART_LAYOUTS) {
      const g = smartArt(id, 1200, 700, 'Text')
      const texts = g.children.filter((c) => c.type === 'text')
      const shapes = g.children.filter((c) => c.type === 'shape')
      expect(texts.length, id).toBeGreaterThanOrEqual(3)
      expect(shapes.length, id).toBeGreaterThanOrEqual(texts.length)
      for (const c of g.children) {
        expect(c.x, `${id} x`).toBeGreaterThanOrEqual(-1)
        expect(c.y, `${id} y`).toBeGreaterThanOrEqual(-1)
        expect(c.x + c.width, `${id} right`).toBeLessThanOrEqual(1201)
        expect(c.y + c.height, `${id} bottom`).toBeLessThanOrEqual(701)
      }
    }
  })

  it('the pyramid bands make one triangle', () => {
    const g = smartArt('basic-pyramid', 900, 600, 'Text')
    const bands = g.children.filter((c) => c.type === 'shape')
    expect(bands.map((b) => b.width)).toEqual([300, 600, 900])
    expect((bands[0] as { path?: string }).path).toBe('M50 0L50 0L100 100L0 100Z')
  })
})
