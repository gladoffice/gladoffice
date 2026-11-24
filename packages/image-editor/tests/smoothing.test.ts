// SPDX-License-Identifier: Apache-2.0
// Smoothing (docs/spec/image-editor.md, Tools › Smoothing): the pen hangs on a string behind
// the pointer, its radius in screen pixels; the string starts slack and the pen catches up on release.
import { describe, expect, it } from 'vitest'
import { Smoother, STRING_PX } from '../src/paint'

/** the pen's path for `points` */
const trace = (s: Smoother, points: [number, number][]) => points.map(([x, y]) => s.push(x, y))

describe('smoothing', () => {
  it('with no smoothing the pen is at the pointer', () => {
    const s = new Smoother(0)
    expect(trace(s, [[0, 0], [3, 4], [10, -2]])).toEqual([[0, 0], [3, 4], [10, -2]])
  })

  it("the pen moves with the pointer's first move: the string grows to half the way travelled", () => {
    const s = new Smoother(0.4)
    const r = 0.4 * STRING_PX
    expect(s.push(0, 0)).toEqual([0, 0])
    // 10 px of a 24 px string: the string is 5 px long, the pen 5 px on
    expect(s.push(10, 0)).toEqual([5, 0])
    expect(s.push(20, 0)).toEqual([10, 0])
    // after twice the radius the string is at its full length
    expect(s.push(100, 0)[0]).toBeCloseTo(100 - r)
  })

  it("the pen stays while the pointer moves inside the string's radius", () => {
    const s = new Smoother(0.4)
    const r = 0.4 * STRING_PX
    s.push(0, 0)
    const pen = s.push(100, 0)
    expect(s.push(pen[0], r - 1)).toEqual(pen)
    expect(s.push(pen[0] + r - 1, 0)).toEqual(pen)
  })

  it('on release the pen catches up with the pointer', () => {
    const s = new Smoother(0.4)
    s.push(0, 0)
    expect(s.end()).toBeNull()
    s.push(100, 0, 0.5)
    expect(s.end()).toEqual([100, 0, 0.5])
    expect(new Smoother(0).end()).toBeNull()
  })

  it("past the radius the pen follows at the radius, along the pointer's path", () => {
    const s = new Smoother(0.5)
    const r = 0.5 * STRING_PX
    s.push(0, 0)
    const [x, y] = s.push(100, 0)
    expect(x).toBeCloseTo(100 - r)
    expect(y).toBe(0)
    const [x2, y2] = s.push(100, 100)
    expect(Math.hypot(100 - x2, 100 - y2)).toBeCloseTo(r)
  })

  it('the radius is in screen pixels: zoomed in it is smaller in picture pixels', () => {
    const s = new Smoother(0.5, 4)
    s.push(0, 0)
    expect(s.push(100, 0)[0]).toBeCloseTo(100 - (0.5 * STRING_PX) / 4)
  })

  it('a shaky line is drawn straighter with smoothing than without', () => {
    // a line along x with a hand's shake of ±6 px across it
    const shaky: [number, number][] = Array.from({ length: 200 }, (_, i) => [i * 2, i % 2 ? 6 : -6])
    const wobble = (path: [number, number][]) => path.slice(40).reduce((sum, [, y]) => sum + Math.abs(y), 0) / (path.length - 40)
    const raw = wobble(trace(new Smoother(0), shaky))
    const smooth = wobble(trace(new Smoother(0.4), shaky))
    expect(raw).toBe(6)
    expect(smooth).toBeLessThan(1)
  })
})
