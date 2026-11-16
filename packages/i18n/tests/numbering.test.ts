// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { toBase26Letters, toRepeatedLetters, toRoman } from '../src/numbering'

describe('list and note numbering', () => {
  it('writes Roman numerals from 1 to 3999 and digits outside them', () => {
    expect([1, 4, 9, 14, 40, 90, 400, 1994, 3999].map(toRoman)).toEqual([
      'i',
      'iv',
      'ix',
      'xiv',
      'xl',
      'xc',
      'cd',
      'mcmxciv',
      'mmmcmxcix',
    ])
    expect(toRoman(2.7)).toBe('ii')
    // a file-controlled number never builds an unbounded string
    expect(toRoman(1e20)).toBe('100000000000000000000')
    expect(toRoman(4000)).toBe('4000')
    expect(toRoman(0)).toBe('0')
    expect(toRoman(-3)).toBe('-3')
    expect(toRoman(Number.NaN)).toBe('NaN')
  })

  it('repeats the letter past z, as Word lists and notes and PowerPoint do, up to 20 times', () => {
    expect([1, 2, 26, 27, 28, 53].map(toRepeatedLetters)).toEqual([
      'a',
      'b',
      'z',
      'aa',
      'bb',
      'aaa',
    ])
    expect(toRepeatedLetters(520)).toBe('z'.repeat(20))
    expect(toRepeatedLetters(521)).toBe('521')
    expect(toRepeatedLetters(0)).toBe('0')
  })

  it('counts in base-26 letters like spreadsheet columns, for page numbers and SEQ fields', () => {
    expect([1, 26, 27, 28, 52, 703].map(toBase26Letters)).toEqual([
      'A',
      'Z',
      'AA',
      'AB',
      'AZ',
      'AAA',
    ])
    expect(toBase26Letters(0)).toBe('')
    expect(toBase26Letters(Number.POSITIVE_INFINITY)).toBe('')
  })
})
