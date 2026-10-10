// SPDX-License-Identifier: Apache-2.0
// Shape Styles (docs/spec/editors.md, Shape Styles).
import { describe, expect, it } from 'vitest'
import { createShape } from './factory'
import { applyShapeLook, SHAPE_STYLES, shapeStyle, STYLE_SLOTS } from './shapeStyles'
import { OFFICE_THEME } from './theme'

describe('shape styles', () => {
  it('shape styles combine theme fills and outlines, dashed included', () => {
    expect(SHAPE_STYLES.length * STYLE_SLOTS.length).toBe(49)
    expect(shapeStyle('outline', 'accent1', OFFICE_THEME)).toEqual({
      fill: '#ffffff',
      stroke: '#4472c4',
      strokeWidth: 2,
      strokeStyle: 'solid',
    })
    expect(shapeStyle('fill', 'accent2', OFFICE_THEME)).toMatchObject({
      fill: '#ed7d31',
      stroke: '#773f19',
    })
    expect(shapeStyle('dashed', 'dk1', OFFICE_THEME, 2)).toEqual({
      fill: 'transparent',
      stroke: '#000000',
      strokeWidth: 8,
      strokeStyle: 'dashed',
    })
    expect(shapeStyle('intense', 'accent6', OFFICE_THEME).shadow).toBeDefined()
    // a deck's own theme colours the styles
    const theme = { ...OFFICE_THEME, colors: { ...OFFICE_THEME.colors, accent1: '#112233' } }
    expect(shapeStyle('fill-light-outline', 'accent1', theme).fill).toBe('#112233')
  })

  it('a style replaces the fill, outline and shadow', () => {
    const el = createShape({
      fillImage: { src: 'data:image/png;base64,AA', mode: 'stretch' },
      strokeGradient: { type: 'linear', angle: 0, stops: [] },
      strokeCompound: 'dbl',
      shadow: { x: 1, y: 1, blur: 1, color: '#000' },
    })
    applyShapeLook(el, shapeStyle('subtle', 'accent1', OFFICE_THEME))
    expect(el).toMatchObject({ fill: '#dae3f3', stroke: '#4472c4', strokeWidth: 2 })
    for (const k of ['fillImage', 'strokeGradient', 'strokeCompound', 'shadow'])
      expect(el).not.toHaveProperty(k)
  })
})
