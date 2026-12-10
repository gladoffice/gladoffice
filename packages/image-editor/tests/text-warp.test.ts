// SPDX-License-Identifier: Apache-2.0
// Warp Text (docs/spec/image-editor.md, Tools › Text: Warp Text).
import { describe, expect, it } from 'vitest'
import { blank } from '../src/pixels'
import { WARP_STYLES, warpPixels, warpPoint, type TextWarp } from '../src/text/warp'
import { contentBox } from '../src/transform'

const warp = (style: TextWarp['style'], bend = 50, more: Partial<TextWarp> = {}): TextWarp => ({
  style,
  bend,
  h: 0,
  v: 0,
  ...more,
})
const near = (a: [number, number], b: [number, number]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9

describe('warp text', () => {
  it('each warp style moves the lettering as its envelope says', () => {
    // every style moves some point of the box with a bend, and none without
    for (const style of WARP_STYLES) {
      const grid = [0.25, 0.5, 0.75].flatMap((u) => [0, 0.5, 1].map((v) => [u, v] as const))
      expect(
        grid.some(([u, v]) => !near(warpPoint(warp(style), u, v), [u, v])),
        style,
      ).toBe(true)
      for (const [u, v] of grid) expect(near(warpPoint(warp(style, 0), u, v), [u, v])).toBe(true)
    }
    // Arc lifts the middle and keeps the ends; a negative bend bends it the other way
    expect(warpPoint(warp('arc'), 0.5, 0)[1]).toBeCloseTo(-0.25)
    expect(warpPoint(warp('arc'), 0, 0)).toEqual([0, 0])
    expect(warpPoint(warp('arc', -50), 0.5, 0)[1]).toBeCloseTo(0.25)
    // Arc Lower keeps the top, Arc Upper the bottom
    expect(warpPoint(warp('arcLower'), 0.5, 0)).toEqual([0.5, 0])
    expect(warpPoint(warp('arcUpper'), 0.5, 1)).toEqual([0.5, 1])
    // Bulge: the top goes up and the bottom down in the middle
    expect(warpPoint(warp('bulge'), 0.5, 0)[1]).toBeLessThan(0)
    expect(warpPoint(warp('bulge'), 0.5, 1)[1]).toBeGreaterThan(1)
    // Vertical: the envelope runs down the lettering
    expect(warpPoint(warp('arc', 50, { vertical: true }), 0, 0.5)[0]).toBeCloseTo(-0.25)
    // Horizontal Distortion: the right side taller than the left
    const tall = (u: number) => {
      const w = warp('arc', 0, { h: 50 })
      return warpPoint(w, u, 1)[1] - warpPoint(w, u, 0)[1]
    }
    expect(tall(1)).toBeGreaterThan(tall(0))
  })

  it('the lettering is drawn through the envelope over its box', () => {
    // a 20 × 4 bar at (10, 20): Arc 100 lifts its middle by half its height, the ends stay
    const p = blank(40, 40)
    for (let y = 20; y < 24; y++)
      for (let x = 10; x < 30; x++) p.data.set([0, 0, 255, 255], (y * 40 + x) * 4)
    const out = warpPixels(p, contentBox(p)!, warp('arc', 100))
    const column = (x: number) => {
      const rows = []
      for (let y = 0; y < 40; y++) if (out.data[(y * 40 + x) * 4 + 3]! > 127) rows.push(y)
      return rows
    }
    expect(column(20)[0]).toBe(18)
    expect(column(10)[0]).toBe(20)
    expect(out.data[(19 * 40 + 20) * 4 + 2]).toBe(255)
    // None: what was drawn
    const same = warpPixels(p, contentBox(p)!, warp('arc', 0))
    expect([...same.data]).toEqual([...p.data])
  })
})
