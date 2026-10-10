// SPDX-License-Identifier: Apache-2.0
// Bullets and numbering (docs/spec/editors.md, Bullets and numbering).
import { describe, expect, it } from 'vitest'
import { createText } from '../utils/factory'
import { formatNumber, listMarker } from './list'

describe('list markers follow the numbering style and start', () => {
  it('formats numbers as PowerPoint does', () => {
    expect([1, 4, 9, 14].map((n) => formatNumber(n, 'romanUcPeriod'))).toEqual([
      'I.',
      'IV.',
      'IX.',
      'XIV.',
    ])
    expect([1, 2, 27].map((n) => formatNumber(n, 'alphaLcParenR'))).toEqual(['a)', 'b)', 'aa)'])
    expect(formatNumber(3, 'arabicParenR')).toBe('3)')
    expect(formatNumber(3)).toBe('3.')
  })
  it('a box starts where it says, and bullets take their symbol', () => {
    const numbered = createText({
      listStyle: 'number',
      numberStyle: 'alphaUcPeriod',
      numberStart: 3,
    })
    expect([1, 2].map((i) => listMarker(numbered, i))).toEqual(['C.', 'D.'])
    expect(listMarker(createText({ listStyle: 'bullet', bulletChar: '➢' }), 1)).toBe('➢')
    expect(listMarker(createText({ listStyle: 'bullet' }), 1)).toBe('•')
  })
})
