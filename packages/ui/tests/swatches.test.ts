// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { hexToHsl, hslToHex, recolourSwatch, swatchColor } from '../src/swatches'

describe('swatches (docs/spec/svg-asset-library.md, 3)', () => {
  it('HSL round-trips #rrggbb', () => {
    for (const hex of ['#e9a77f', '#183e37', '#ffffff', '#000000', '#808080', '#e47869'])
      expect(hslToHex(hexToHsl(hex)!)).toBe(hex)
    expect(hexToHsl('red')).toBeNull()
  })

  it('recolouring a swatch keeps each tone offset from the base in HSL', () => {
    const skin = { id: 'skin', color: '#E9A77F', tones: { shade: '#BE795E' } }
    const next = recolourSwatch(skin, '#8D5524')
    expect(next.color).toBe('#8d5524')
    const [a, b] = [hexToHsl(skin.color)!, hexToHsl(skin.tones.shade)!]
    const [c, d] = [hexToHsl(next.color)!, hexToHsl(next.tones!.shade!)!]
    expect(d.l - c.l).toBeCloseTo(b.l - a.l, 2)
    expect(d.l).toBeLessThan(c.l)
    expect(recolourSwatch(skin, 'nope')).toBe(skin)
  })

  it('a reference names a base or a tone', () => {
    const swatches = [{ id: 'primary', color: '#2f6b57', tones: { deep: '#183e37' } }]
    expect(swatchColor(swatches, 'primary')).toBe('#2f6b57')
    expect(swatchColor(swatches, 'primary.deep')).toBe('#183e37')
    expect(swatchColor(swatches, 'primary.light')).toBeNull()
    expect(swatchColor(swatches, 'accent')).toBeNull()
  })
})
