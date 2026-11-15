// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { formatHex, hslToRgb, parseHexColor, rgbToHsl } from '../src/color'

describe('hex colours', () => {
  it('reads #rgb, #rgba, #rrggbb and #rrggbbaa in any case, with channels 0-255 and alpha 0-1', () => {
    expect(parseHexColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseHexColor(' #F008 ')).toEqual({ r: 255, g: 0, b: 0, a: 0x88 / 255 })
    expect(parseHexColor('#4472C4')).toEqual({ r: 0x44, g: 0x72, b: 0xc4, a: 1 })
    expect(parseHexColor('#00000080')).toEqual({ r: 0, g: 0, b: 0, a: 128 / 255 })
  })

  it('refuses anything else, a missing # included', () => {
    for (const text of ['fff', '#ff', '#fffff', '#fffffff', '#ggg', 'red', '', '#'])
      expect(parseHexColor(text), text).toBeNull()
  })

  it('writes #rrggbb, with the alpha only when translucent, rounding and clamping', () => {
    expect(formatHex({ r: 68, g: 114, b: 196 })).toBe('#4472c4')
    expect(formatHex({ r: 300, g: -5, b: 127.6, a: 1 })).toBe('#ff0080')
    expect(formatHex({ r: 0, g: 0, b: 0, a: 0.5 })).toBe('#00000080')
  })
})

describe('HSL', () => {
  it('converts 0-255 RGB to hue degrees and 0-1 saturation and lightness, and back', () => {
    expect(rgbToHsl(255, 0, 0)).toEqual([0, 1, 0.5])
    expect(rgbToHsl(128, 128, 128)).toEqual([0, 0, 128 / 255])
    const [h, s, l] = rgbToHsl(68, 114, 196)
    expect(hslToRgb(h, s, l)).toEqual([68, 114, 196])
    expect(hslToRgb(120, 1, 0.25)).toEqual([0, 128, 0])
  })
})
