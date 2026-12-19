// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import { type Glyph, groupGlyphs } from './measureText'

const g = (ch: string, left: number, top = 0, source = 0, width = 10): Glyph => ({
  ch,
  left,
  right: left + width,
  top,
  height: 20,
  source,
})

describe('groupGlyphs', () => {
  it('left-to-right: one segment per row, starting at the first glyph', () => {
    const rows = groupGlyphs([g('a', 0), g('b', 10), g('c', 0, 24), g('d', 10, 24)], 16)
    expect(rows.map((r) => r.segs.map((s) => [s.left, s.text]))).toEqual([[[0, 'ab']], [[0, 'cd']]])
  })

  it('right-to-left: glyphs move leftwards, the segment starts at the leftmost one', () => {
    const rows = groupGlyphs([g('ا', 90), g('ب', 80), g('ت', 70)], 16)
    expect(rows).toHaveLength(1)
    expect(rows[0].segs).toHaveLength(1)
    expect(rows[0].segs[0].left).toBe(70)
    expect(rows[0].segs[0].text).toBe('ابت')
  })

  it('a new run style starts a new segment; mixed sizes share a row by baseline', () => {
    const big = { ...g('B', 0, 0, 0), height: 60, ascent: 48, run: '{"fontSize":60}' }
    const small = { ...g('s', 40, 32, 1), ascent: 16, run: '{}' }
    const rows = groupGlyphs([big, small, { ...small, ch: 't', left: 50 }], 20)
    expect(rows).toHaveLength(1)
    expect(rows[0].baseline).toBe(48)
    expect(rows[0].segs.map((s) => [s.text, s.run])).toEqual([
      ['B', '{"fontSize":60}'],
      ['st', '{}'],
    ])
  })

  it('a jump to another text node (list marker → item) starts a new segment', () => {
    const rows = groupGlyphs([g('•', 0, 0, 0), g('I', 30, 0, 1), g('t', 40, 0, 1)], 16)
    expect(rows[0].segs.map((s) => [s.left, s.text])).toEqual([
      [0, '•'],
      [30, 'It'],
    ])
  })
})
