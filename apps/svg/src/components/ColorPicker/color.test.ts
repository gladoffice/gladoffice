// SPDX-License-Identifier: Apache-2.0
// The gradient's angle (docs/spec/svg-editor.md, Gradient direction).
import { describe, expect, it } from 'vitest'
import type { Paint } from '../../model/types'
import {
  defaultGradient,
  defaultRadialGradient,
  gradientAngle,
  gradientAtAngle,
  paintPreview,
} from './color'

type Gradient = Extract<Paint, { kind: 'linear-gradient' }>
const base = defaultGradient('#4f8cff') as Gradient

describe('the gradient angle', () => {
  it('reads 0 left to right and 90 top to bottom', () => {
    expect(gradientAngle(base)).toBe(0)
    expect(gradientAngle({ ...base, from: { x: 0, y: 0 }, to: { x: 0, y: 50 } })).toBe(90)
    expect(gradientAngle({ ...base, from: { x: 10, y: 0 }, to: { x: 0, y: 0 } })).toBe(180)
    expect(gradientAngle({ ...base, from: { x: 0, y: 10 }, to: { x: 0, y: 0 } })).toBe(270)
  })

  it("a new gradient runs across the shape's own box", () => {
    const line = (x: number, y: number, width: number, height: number) =>
      defaultGradient('#4f8cff', { x, y, width, height })
    expect(line(10, 20, 300, 100)).toMatchObject({ from: { x: 10, y: 70 }, to: { x: 310, y: 70 } })
    expect(line(0, 0, 40, 40)).toMatchObject({ from: { x: 0, y: 20 }, to: { x: 40, y: 20 } })
    // an upright line has no width to cross
    expect(line(5, 0, 0, 80)).toMatchObject({ from: { x: 5, y: 0 }, to: { x: 5, y: 80 } })
  })

  it("the gradient angle sets from and to across the shape's box", () => {
    const box = { x: 0, y: 0, width: 200, height: 100 }
    expect(gradientAtAngle(base, 0, box)).toMatchObject({
      from: { x: 0, y: 50 },
      to: { x: 200, y: 50 },
      stops: base.stops,
    })
    expect(gradientAtAngle(base, 90, box)).toMatchObject({
      from: { x: 100, y: 0 },
      to: { x: 100, y: 100 },
    })
    // 45°: through the centre, long enough to reach the far corners
    const diagonal = gradientAtAngle(base, 45, box)
    expect(diagonal.from.x).toBeCloseTo(25)
    expect(diagonal.from.y).toBeCloseTo(-25)
    expect(diagonal.to.x).toBeCloseTo(175)
    expect(diagonal.to.y).toBeCloseTo(125)
    expect(gradientAngle(diagonal)).toBe(45)
  })

  it('a gradient angle preset turns the line', () => {
    // no box (the artboard background): the line turns about its middle
    const turned = gradientAtAngle(base, 90)
    expect(turned.from.x).toBeCloseTo(50)
    expect(turned.from.y).toBeCloseTo(-50)
    expect(turned.to.x).toBeCloseTo(50)
    expect(turned.to.y).toBeCloseTo(50)
    expect(gradientAngle(gradientAtAngle(base, 225))).toBe(225)
  })
})

describe('the radial gradient', () => {
  it("Radial in the Fill picker centres a gradient in the shape's box", () => {
    expect(defaultRadialGradient('#336699', { x: 10, y: 20, width: 200, height: 100 })).toEqual({
      kind: 'radial-gradient',
      center: { x: 110, y: 70 },
      radius: 100,
      stops: [
        { offset: 0, color: '#336699', opacity: 1 },
        { offset: 1, color: '#a9d0ff', opacity: 1 },
      ],
    })
    // without a box (the artboard background) it sits on 0 to 100 like the linear one
    expect(defaultRadialGradient('#336699')).toMatchObject({ center: { x: 50, y: 50 }, radius: 50 })
  })

  it('previews as a CSS radial gradient', () => {
    expect(paintPreview(defaultRadialGradient('#336699'))).toBe(
      'radial-gradient(circle, #336699 0%, #a9d0ff 100%)',
    )
  })
})
