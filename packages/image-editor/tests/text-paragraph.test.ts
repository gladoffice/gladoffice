// SPDX-License-Identifier: Apache-2.0
// Paragraph text (docs/spec/image-editor.md, Tools › Text: Paragraph text).
import { describe, expect, it } from 'vitest'
import { layoutLines, type Measure } from '../src/text/layout'
import type { RunStyle } from '../src/text/runs'

const S: RunStyle = {
  font: 'Noto Sans',
  size: 10,
  bold: false,
  italic: false,
  underline: false,
  color: '#000000',
}
/** 5 px a character */
const measure: Measure = (text) => ({ width: [...text].length * 5, ascent: 8, descent: 2 })
const lines = (text: string, width?: number) =>
  layoutLines([{ text, style: S }], 0, 0, measure, S, width).map((l) =>
    l.pieces.map((p) => p.text).join(''),
  )

describe('paragraph text', () => {
  it('a dragged Text frame wraps the text at its width', () => {
    // 40 px: eight characters a line, the breaks at spaces
    expect(lines('the quick brown fox', 40)).toEqual(['the ', 'quick ', 'brown ', 'fox'])
    expect(lines('one two three', 60)).toEqual(['one two ', 'three'])
    // a word longer than the width breaks inside it; CJK breaks between characters
    expect(lines('abcdefghijkl', 40)).toEqual(['abcdefgh', 'ijkl'])
    expect(lines('漢字漢字漢字', 20)).toEqual(['漢字漢字', '漢字'])
    // Enter's paragraphs stay, each wrapped; without a width nothing wraps
    expect(lines('ab cd\nef', 15)).toEqual(['ab ', 'cd', 'ef'])
    expect(lines('the quick brown fox')).toEqual(['the quick brown fox'])
  })

  it('wrapped lines follow one another with their pieces placed from the left', () => {
    const laid = layoutLines([{ text: 'aa bb', style: S }], 3, 4, measure, S, 15)
    expect(laid.map((l) => l.pieces[0]!.x)).toEqual([3, 3])
    expect(laid[1]!.top).toBeCloseTo(laid[0]!.bottom)
  })
})
