// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { formatColor, hsvToRgb, parseColor, parseHexColor, rgbToHsv } from '../src/color'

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

describe('parseColor', () => {
  const rgba = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a })

  it('reads #rgb, #rgba, #rrggbb and #rrggbbaa', () => {
    expect(parseColor('#fff')).toEqual(rgba(255, 255, 255))
    expect(parseColor('#F008')).toEqual(rgba(255, 0, 0, 0x88 / 255))
    expect(parseColor(' #4f8cff ')).toEqual(rgba(0x4f, 0x8c, 0xff))
    expect(parseColor('#4F8CFF80')).toEqual(rgba(0x4f, 0x8c, 0xff, 0x80 / 255))
  })

  it('reads rgb() and rgba() with commas, spaces, a slash and percentages', () => {
    expect(parseColor('rgb(255,0,0)')).toEqual(rgba(255, 0, 0))
    expect(parseColor('RGBA(10, 20, 30, .25)')).toEqual(rgba(10, 20, 30, 0.25))
    expect(parseColor('rgb(10 20 30)')).toEqual(rgba(10, 20, 30))
    expect(parseColor('rgb(10 20 30 / 0.5)')).toEqual(rgba(10, 20, 30, 0.5))
    expect(parseColor('rgb(10 20 30 / 50%)')).toEqual(rgba(10, 20, 30, 0.5))
    // a percentage is of 255 for a channel and of 1 for the alpha
    expect(parseColor('rgb(50%, 0%, 100%)')).toEqual(rgba(127.5, 0, 255))
    expect(parseColor('rgb(10.5, 20.25, 30.75)')).toEqual(rgba(10.5, 20.25, 30.75))
  })

  it('clamps channels to 0-255 and the alpha to 0-1', () => {
    expect(parseColor('rgba(300, -5, 20, 2)')).toEqual(rgba(255, 0, 20, 1))
    expect(parseColor('rgb(10 20 30 / -1)')).toEqual(rgba(10, 20, 30, 0))
  })

  it('reads hsl() and hsla(), the hue in degrees', () => {
    expect(parseColor('hsl(120, 100%, 50%)')).toEqual(rgba(0, 255, 0))
    expect(parseColor('hsla(0, 100%, 50%, 0.5)')).toEqual(rgba(255, 0, 0, 0.5))
    expect(parseColor('hsl(240deg 100% 50% / 25%)')).toEqual(rgba(0, 0, 255, 0.25))
    expect(parseColor('hsl(-120, 100%, 25%)')).toEqual(rgba(0, 0, 127.5))
    expect(parseColor('hsl(0, 0%, 100%)')).toEqual(rgba(255, 255, 255))
  })

  it('reads the CSS colour names in any case', () => {
    expect(parseColor('red')).toEqual(rgba(255, 0, 0))
    expect(parseColor('Green')).toEqual(rgba(0, 128, 0))
    expect(parseColor('grey')).toEqual(parseColor('gray'))
    expect(parseColor('rebeccapurple')).toEqual(rgba(0x66, 0x33, 0x99))
  })

  it('refuses everything else, transparent and currentColor included', () => {
    for (const text of [
      '',
      '#',
      'fff',
      '#ab',
      '#abcde',
      '#ggg',
      '#12345g',
      'rgb()',
      'rgb(1,2)',
      'rgba(1,2,3,4,5)',
      'rgb(a,b,c)',
      'rgb(12abc,1,1)',
      'hsl(1,2)',
      'transparent',
      'currentColor',
      'none',
      'url(#a)',
      'constructor',
    ])
      expect(parseColor(text), text).toBeNull()
  })
})

describe('formatColor', () => {
  it('writes #rrggbb when opaque and #rrggbbaa when translucent, channels rounded and clamped', () => {
    expect(formatColor({ r: 255, g: 0, b: 127.5, a: 1 })).toBe('#ff0080')
    expect(formatColor({ r: 300, g: -1, b: 0, a: 0.5 })).toBe('#ff000080')
    expect(formatColor({ r: 0, g: 0, b: 0, a: 0 })).toBe('#00000000')
  })

  it('round-trips every hex form through parseColor', () => {
    for (const hex of ['#000000', '#4f8cff', '#4f8cff80', '#ffffff00'])
      expect(formatColor(parseColor(hex)!)).toBe(hex)
  })
})
