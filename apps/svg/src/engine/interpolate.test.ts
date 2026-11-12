// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { interpolateValue } from './interpolate'

describe('interpolateValue', () => {
  it('lerps numeric properties at boundaries and between them', () => {
    expect(interpolateValue('x', 10, 30, 0)).toBe(10)
    expect(interpolateValue('x', 10, 30, 0.25)).toBe(15)
    expect(interpolateValue('x', 10, 30, 1)).toBe(30)
    expect(interpolateValue('rotation', -10, 10, 1.25)).toBe(15)
  })

  it('normalizes and interpolates supported color forms in sRGB', () => {
    expect(interpolateValue('fillColor', '#f00', '#00ff00', 0)).toBe('#ff0000')
    expect(interpolateValue('fillColor', '#000000', 'rgb(255, 128, 64)', 0.5)).toBe('#804020')
    expect(interpolateValue('strokeColor', '#00000000', '#ffffffff', 0.5)).toBe(
      'rgba(128,128,128,0.5)',
    )
    expect(interpolateValue('fillColor', 'rgba(10,20,30,0.2)', 'rgba(30,40,50,0.6)', 0.5)).toBe(
      'rgba(20,30,40,0.4)',
    )
    expect(interpolateValue('fillColor', 'rgb(100% 0% 0% / 50%)', '#0000ff', 1)).toBe('#0000ff')
  })

  it('holds the left value when a color is invalid or value types differ', () => {
    expect(interpolateValue('fillColor', 'currentColor', '#ffffff', 0.5)).toBe('currentColor')
    expect(interpolateValue('opacity', '1', 0, 0.5)).toBe('1')
  })

  it('interpolates every absolute SVG path command pairwise', () => {
    const a = 'M0 0 L10 10 H20 V30 C1 2 3 4 5 6 S7 8 9 10 Q11 12 13 14 T15 16 A4 5 0 0 1 20 20 Z'
    const b =
      'M10 10 L20 20 H30 V40 C3 4 5 6 7 8 S9 10 11 12 Q13 14 15 16 T17 18 A6 7 10 1 0 30 30 Z'
    expect(interpolateValue('pathD', a, b, 0.5)).toBe(
      'M5 5 L15 15 H25 V35 C2 3 4 5 6 7 S8 9 10 11 Q12 13 14 15 T16 17 A5 6 5 0.5 0.5 25 25 Z',
    )
  })

  it('interpolates relative commands and expands implicit move/line repetitions', () => {
    const a = 'm0 0 10 10 l5 5 h2 v3 c1 2 3 4 5 6 s7 8 9 10 q1 2 3 4 t5 6 a4 5 0 0 1 8 9 z'
    const b = 'm2 2 12 12 l7 7 h4 v5 c3 4 5 6 7 8 s9 10 11 12 q3 4 5 6 t7 8 a6 7 2 1 0 10 11 z'
    expect(interpolateValue('pathD', a, b, 0.5)).toContain('m1 1 l11 11 l6 6 h3 v4')
    expect(interpolateValue('pathD', a, b, 0.5)).toContain('a5 6 1 0.5 0.5 9 10 z')
  })

  it('holds the left path for mismatched commands, counts, or malformed data', () => {
    expect(interpolateValue('pathD', 'M0 0 L10 10', 'M0 0 C1 2 3 4 5 6', 0.5)).toBe('M0 0 L10 10')
    expect(interpolateValue('pathD', 'M0 0 L10 10', 'M0 0 L10 10 L20 20', 0.5)).toBe('M0 0 L10 10')
    expect(interpolateValue('pathD', 'M0 nope', 'M0 0', 0.5)).toBe('M0 nope')
  })
})
