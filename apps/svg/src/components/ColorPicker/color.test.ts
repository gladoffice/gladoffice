// SPDX-License-Identifier: Apache-2.0
// The gradient's angle (docs/spec/svg-editor.md, Gradient direction).
import { describe, expect, it } from 'vitest'
import type { Paint } from '../../model/types'
import { defaultGradient, gradientAngle, gradientAtAngle } from './color'

type Gradient = Extract<Paint, { kind: 'linear-gradient' }>
const base = defaultGradient('#4f8cff') as Gradient

describe('the gradient angle', () => {
  it('reads 0 left to right and 90 top to bottom', () => {
    expect(gradientAngle(base)).toBe(0)
    expect(gradientAngle({ ...base, from: { x: 0, y: 0 }, to: { x: 0, y: 50 } })).toBe(90)
    expect(gradientAngle({ ...base, from: { x: 10, y: 0 }, to: { x: 0, y: 0 } })).toBe(180)
    expect(gradientAngle({ ...base, from: { x: 0, y: 10 }, to: { x: 0, y: 0 } })).toBe(270)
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
