// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { groupsPairs, readAmount, readNumber, regionMarks } from '../src/region-number'

const us = regionMarks('en-US')
const de = regionMarks('de-DE')
const ch = regionMarks('de-CH')
const fr = regionMarks('fr-FR')
const india = regionMarks('en-IN')

describe('region numbers', () => {
  it.each([
    ['5', us, { v: 5 }],
    ['.5', us, { v: 0.5 }],
    ['-1,234.5', us, { v: -1234.5, z: '#,##0.00' }],
    ['1.234', de, { v: 1234, z: '#,##0' }],
    ['1,5', de, { v: 1.5 }],
    ["1'234", ch, { v: 1234, z: '#,##0' }],
    ['1,23,456', india, { v: 123456, z: '#,##0' }],
    ['1,23,456', us, null],
    ['1e3', us, { v: 1000, z: '0.00E+00' }],
    ['1e999', us, null],
    ['12%', us, { v: 0.12, z: '0%' }],
    ['12.5 %', us, { v: 0.125, z: '0.00%' }],
    // codes and identifiers stay text
    ['007', us, null],
    ['0', us, { v: 0 }],
    ['123456789012345', us, { v: 123456789012345 }],
    ['1234567890123456', us, null],
    ['.', us, null],
    ['', us, null],
  ])('typing %j', (text, marks, value) => {
    expect(readNumber(text, true, marks)).toEqual(value)
  })

  it('a file reads neither a plus nor a percent, and a telephone number stays text', () => {
    expect(readNumber('+5', true, us)).toEqual({ v: 5 })
    expect(readNumber('+5', false, us)).toBeNull()
    expect(readNumber('5%', false, us)).toBeNull()
    expect(readNumber('+33 123 456', true, fr)).toBeNull()
    expect(readNumber('33 123 456', true, fr)).toEqual({ v: 33123456, z: '#,##0' })
  })

  it.each([
    ['$5', us, { v: 5, z: '$#,##0' }],
    ['$ 1,234.50', us, { v: 1234.5, z: '$ #,##0.00' }],
    ['-$5', us, { v: -5, z: '$#,##0' }],
    ['5,00 €', de, { v: 5, z: '#,##0.00 "€"' }],
    ['5€', de, { v: 5, z: '#,##0"€"' }],
    ['CHF 5', ch, { v: 5, z: '"CHF" #,##0' }],
    ['CHF 5', us, null],
    ['($5.00)', us, { v: -5, z: '$#,##0.00_);($#,##0.00)' }],
    ['$ (5.00)', us, { v: -5, z: '$ #,##0.00_);($ #,##0.00)' }],
    ['(5)', us, { v: -5 }],
    ['- 5', us, { v: -5 }],
    // neither money nor a negative, or either of them twice
    ['5', us, null],
    ['$5$', us, null],
    ['-$-5', us, null],
    ['(-5)', us, null],
    ['$5%', us, null],
    ['$007', us, null],
  ])('money %j', (text, marks, value) => {
    expect(readAmount(text, marks)).toEqual(value)
  })

  it('only India groups by two', () => {
    expect(['en-IN', 'hi-IN', 'en-US', 'de-DE'].map(groupsPairs)).toEqual([
      true,
      true,
      false,
      false,
    ])
  })
})
