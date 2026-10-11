// SPDX-License-Identifier: Apache-2.0
// Gradient variations (docs/spec/editors.md, Gradient variations).
import { describe, expect, it } from 'vitest'
import { createShape } from './factory'
import { gradientVariation, setShapeFill } from './fills'

describe('gradient variations', () => {
  it('gradient variations run light and dark in four directions', () => {
    expect(gradientVariation('#4472c4', 'light', 'down')).toEqual({
      type: 'linear',
      angle: 180,
      stops: [
        { color: '#b4c7e7', offset: 0 },
        { color: '#4472c4', offset: 1 },
      ],
    })
    const dark = gradientVariation('#4472c4', 'dark', 'left')
    expect(dark.angle).toBe(270)
    expect(dark.stops.map((s) => s.color)).toEqual(['#4472c4', '#223962'])
    expect(gradientVariation('#4472c4', 'dark', 'up').angle).toBe(0)
    expect(gradientVariation('#4472c4', 'light', 'right').angle).toBe(90)
  })
})

describe('one fill at a time', () => {
  it('a solid or gradient fill replaces a picture or pattern fill', () => {
    const shape = createShape({
      fillImage: { src: 'data:image/png;base64,AA==', mode: 'stretch' },
      fillPattern: { preset: 'pct50', fg: '#000000', bg: '#ffffff' },
    })
    setShapeFill(shape, '#ff0000')
    expect(shape.fill).toBe('#ff0000')
    expect(shape.fillImage).toBeUndefined()
    expect(shape.fillPattern).toBeUndefined()
  })
})
