// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { hsvToRgb, parseHexColor, rgbToHsv } from '../src/color'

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
})

describe('HSV', () => {
  it("converts 0-255 RGB to the pickers' hue degrees and 0-1 saturation and value, and back", () => {
    expect(rgbToHsv(255, 0, 0)).toEqual({ h: 0, s: 1, v: 1 })
    expect(rgbToHsv(0, 0, 0)).toEqual({ h: 0, s: 0, v: 0 })
    expect(rgbToHsv(255, 0, 255).h).toBe(300)
    expect(hsvToRgb({ h: 120, s: 1, v: 0.5 })).toEqual({ r: 0, g: 127.5, b: 0 })
    const back = hsvToRgb(rgbToHsv(68, 114, 196))
    expect([back.r, back.g, back.b].map(Math.round)).toEqual([68, 114, 196])
    // the end of the hue circle is red again
    expect(hsvToRgb({ h: 360, s: 1, v: 1 })).toEqual({ r: 255, g: 0, b: 0 })
  })
})
