// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { normalizeSwatchHex, swatchGridMove } from '../src/color-palette'

describe('the Word-style palette grid', () => {
  // three rows: 10, 10 and 4 swatches
  const lengths = [10, 10, 4]

  it('moves with the arrows, wrapping across rows and around the grid', () => {
    expect(swatchGridMove('ArrowRight', 0, 9, lengths)).toEqual([1, 0])
    expect(swatchGridMove('ArrowRight', 2, 3, lengths)).toEqual([0, 0])
    expect(swatchGridMove('ArrowLeft', 0, 0, lengths)).toEqual([2, 3])
    expect(swatchGridMove('ArrowDown', 2, 1, lengths)).toEqual([0, 1])
    expect(swatchGridMove('ArrowUp', 0, 1, lengths)).toEqual([2, 1])
  })

  it('left and right change places right to left, the rows keep their order', () => {
    expect(swatchGridMove('ArrowLeft', 0, 3, lengths, true)).toEqual([0, 4])
    expect(swatchGridMove('ArrowRight', 1, 0, lengths, true)).toEqual([0, 9])
    expect(swatchGridMove('ArrowDown', 0, 1, lengths, true)).toEqual([1, 1])
  })

  it('keeps the column inside a shorter row and goes to a row end with Home and End', () => {
    expect(swatchGridMove('ArrowDown', 1, 8, lengths)).toEqual([2, 3])
    expect(swatchGridMove('Home', 1, 5, lengths)).toEqual([1, 0])
    expect(swatchGridMove('End', 1, 5, lengths)).toEqual([1, 9])
    expect(swatchGridMove('Enter', 1, 5, lengths)).toBeNull()
  })

  it('writes a swatch as #RRGGBB in upper case', () => {
    expect(normalizeSwatchHex('4472c4')).toBe('#4472C4')
    expect(normalizeSwatchHex('#ff0000')).toBe('#FF0000')
  })
})
