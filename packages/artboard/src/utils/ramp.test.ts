// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { addRamp, COOL_HUE, hexToOklch, hueTurn, makeRamp, maxChroma, WARM_HUE } from './ramp'
import { createDocument } from '../model'
import { applyDesignOps } from '../agent/design-ops'

const COLOURS = ['#c8323c', '#3b82f6', '#22a35a', '#f2c94c', '#7c3aed', '#8a8a8a', '#e07a5f']
const away = (h: number, target: number) => Math.abs(hueTurn(h, target))

describe('Shades', () => {
  it("a ramp's lightness rises step by step", () => {
    for (const c of COLOURS)
      for (const n of [5, 6, 7, 8, 9]) {
        const ramp = makeRamp(c, n)
        expect(ramp).toHaveLength(n)
        const ls = ramp.map((h) => hexToOklch(h)[0])
        for (let i = 1; i < n; i++) expect(ls[i]!).toBeGreaterThan(ls[i - 1]! + 0.01)
      }
  })

  it('a ramp keeps the colour itself as its middle step', () => {
    expect(makeRamp('#C8323C', 7)[3]).toBe('#c8323c')
    expect(makeRamp('#c8323c', 6)[2]).toBe('#c8323c')
    expect(makeRamp('#c8323c', 9)[4]).toBe('#c8323c')
  })

  it('shadows turn cool and lights warm', () => {
    for (const c of COLOURS.filter((c) => hexToOklch(c)[1] > 0.05)) {
      const ramp = makeRamp(c, 7)
      const h0 = hexToOklch(c)[2]
      const darkest = hexToOklch(ramp[0]!)[2]
      const lightest = hexToOklch(ramp[6]!)[2]
      expect(away(darkest, COOL_HUE)).toBeLessThan(away(h0, COOL_HUE))
      expect(away(lightest, WARM_HUE)).toBeLessThan(away(h0, WARM_HUE))
    }
    // a red: the shadows turn towards purple, the lights towards orange
    const red = makeRamp('#c8323c', 7)
    expect(hueTurn(hexToOklch('#c8323c')[2], hexToOklch(red[0]!)[2])).toBeLessThan(0)
    expect(hueTurn(hexToOklch('#c8323c')[2], hexToOklch(red[6]!)[2])).toBeGreaterThan(0)
  })

  it('the darks are more saturated than the lights', () => {
    // saturation: chroma against the most sRGB holds at that lightness and hue
    const sat = (hex: string) => {
      const [l, c, h] = hexToOklch(hex)
      return c / Math.max(1e-6, maxChroma(l, h))
    }
    for (const c of ['#c8323c', '#3b82f6', '#22a35a', '#e07a5f']) {
      const ramp = makeRamp(c, 7)
      expect(sat(ramp[5]!)).toBeLessThan(sat(c))
      expect(sat(ramp[1]!)).toBeGreaterThan(sat(ramp[5]!) + 0.1)
    }
  })

  it('ramp steps stay in the sRGB gamut', () => {
    for (const c of [...COLOURS, '#ff00ff', '#00ffff', '#000000', '#ffffff', '#0000ff'])
      for (const hex of makeRamp(c, 9)) expect(hex).toMatch(/^#[0-9a-f]{6}$/)
    // a saturated colour asks for more chroma in the darks than sRGB holds: clamped, not clipped
    const blue = makeRamp('#0000ff', 7).map(hexToOklch)
    expect(blue[0]![2]).toBeGreaterThan(250)
  })

  it('addRamp keeps one ramp per colour, at most eight', () => {
    const doc = createDocument({ width: 100, height: 100 })
    addRamp(doc, '#c8323c')
    addRamp(doc, '#c8323c', 5)
    expect(doc.ramps).toHaveLength(1)
    expect(doc.ramps![0]!.colors).toHaveLength(5)
    for (let i = 0; i < 10; i++) addRamp(doc, `#${(i * 20 + 16).toString(16)}4080`)
    expect(doc.ramps).toHaveLength(8)
  })

  it('makeRamp adds a ramp and answers with its colours', () => {
    const result = applyDesignOps(createDocument({ width: 100, height: 100 }), [
      { op: 'makeRamp', color: '#3b82f6' },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.records[0]!.colors).toEqual(makeRamp('#3b82f6', 7))
    expect(result.doc.ramps).toEqual([{ base: '#3b82f6', colors: makeRamp('#3b82f6', 7) }])
  })

  it('a named colour or fractional rgb() gives a ramp of that colour in #rrggbb', () => {
    const red = makeRamp('red', 7)
    expect(red[3]).toBe('#ff0000')
    expect(red).toEqual(makeRamp('#ff0000', 7))
    const frac = makeRamp('rgb(127.5,0,0)', 7)
    for (const c of frac) expect(c).toMatch(/^#[0-9a-f]{6}$/)
    expect(frac[3]).toBe('#800000')
  })

  it('a colour it cannot read is refused, not taken for black', () => {
    expect(() => makeRamp('notacolour', 7)).toThrow()
  })
})
