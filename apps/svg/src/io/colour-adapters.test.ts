// SPDX-License-Identifier: Apache-2.0
// The SVG editor's colour readers are adapters on @gladoffice/ui/color: the import's CSS
// string, Lottie's 0-1 channels, the keyframe interpolation and the picker's fallback.
import { describe, expect, it } from 'vitest'
import { parseColor as pickerColor, rgbaString } from '../components/ColorPicker/color'
import { interpolateValue } from '../engine/interpolate'
import { parseColor as lottieColor } from './lottie-export-props'
import { parseColor as importColor } from './svg-import-style'

describe('the import reads every CSS colour as #rrggbb or rgba()', () => {
  it('hex, rgb() and hsl(), opaque as hex', () => {
    expect(importColor('#ABC')).toBe('#aabbcc')
    expect(importColor('#4f8cffff')).toBe('#4f8cff')
    expect(importColor('rgb(10 20 30)')).toBe('#0a141e')
    expect(importColor('hsl(120, 100%, 50%)')).toBe('#00ff00')
  })

  it('translucent as rgba() with the exact alpha', () => {
    expect(importColor('#4f8cff80')).toBe('rgba(79,140,255,0.50196078)')
    expect(importColor('rgba(10, 20, 30, .25)')).toBe('rgba(10,20,30,0.25)')
    expect(importColor('hsla(0, 100%, 50%, 0.5)')).toBe('rgba(255,0,0,0.5)')
    expect(importColor('transparent')).toBe('rgba(0,0,0,0)')
  })

  it('every CSS name, not only the basic ones', () => {
    expect(importColor('Red')).toBe('#ff0000')
    expect(importColor('coral')).toBe('#ff7f50')
    expect(importColor('rebeccapurple')).toBe('#663399')
  })

  it('a percentage is of 255, rounded as browsers do', () => {
    expect(importColor('rgb(50%, 25%, 100%)')).toBe('#8040ff')
  })

  it('leaves the rest to be preserved', () => {
    for (const value of ['currentColor', 'none', 'inherit', 'url(#a)', '#ggg', 'rgb(1,2)'])
      expect(importColor(value), value).toBeNull()
  })
})

describe('Lottie reads 0-1 channels', () => {
  it('from any CSS colour', () => {
    expect(lottieColor('#ff0000')).toEqual({ r: 1, g: 0, b: 0, a: 1 })
    expect(lottieColor('rgb(50% 0% 100% / 40%)')).toEqual({ r: 0.5, g: 0, b: 1, a: 0.4 })
    expect(lottieColor('orange')).toEqual({ r: 1, g: 165 / 255, b: 0, a: 1 })
    expect(lottieColor('transparent')).toBeNull()
  })
})

describe('keyframe colours interpolate from any CSS colour', () => {
  it('names and hsl() too', () => {
    expect(interpolateValue('fillColor', 'red', 'blue', 0.5)).toBe('#800080')
    expect(interpolateValue('fillColor', 'hsl(0, 100%, 50%)', '#00000000', 0.5)).toBe(
      'rgba(128,0,0,0.5)',
    )
    // what it cannot read stays as it is
    expect(interpolateValue('fillColor', 'currentColor', '#000', 0.5)).toBe('currentColor')
  })
})

describe('the picker', () => {
  it('reads 4- and 8-digit hex and falls back to its blue', () => {
    expect(rgbaString(pickerColor('#ff000080'))).toBe('rgba(255,0,0,0.502)')
    expect(pickerColor('not a colour')).toEqual({ r: 79, g: 140, b: 255, a: 1 })
  })
})
