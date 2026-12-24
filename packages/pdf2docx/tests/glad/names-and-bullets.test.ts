// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { analyzeChars, groupIntoBlocks, parseListMarker } from '../../src/analyze'
import { familyFromPsName } from '../../src/extract/fontname'
import { mkText } from '../helpers/chars'

const lineOf = (text: string, y = 700) => analyzeChars(mkText(text, 72, { y }).chars)[0]!

describe('what Word and LibreOffice write into a PDF', () => {
  it('a CJK system family keeps its name in the bold form Word writes', () => {
    expect(familyFromPsName('ABCDEF+SimSun,Bold')).toBe('SimSun')
    expect(familyFromPsName('PMingLiU,BoldItalic')).toBe('PMingLiU')
    expect(familyFromPsName('MingLiU-ExtB,Bold')).toBe('MingLiU-ExtB')
  })

  it('the Symbol-font bullet (private-use U+F0B7) starts a list item', () => {
    expect(parseListMarker(lineOf('\uF0B7 item'))?.kind).toBe('bullet')
  })
})

describe('source paragraphs', () => {
  it('ends a paragraph where the source paragraph ends, and only there', () => {
    const at = (y: number, id?: number) => ({
      ...lineOf('The harbour master writes about lanterns and tides.', y),
      sourceParagraph: id,
    })
    const blocks = groupIntoBlocks([at(700, 1), at(688, 1), at(676, 2)])
    expect(blocks.map((b) => b.kind === 'text' && b.lines.length)).toEqual([2, 1])
    // untagged lines (every PDF) cluster by geometry as before
    expect(groupIntoBlocks([at(700), at(688), at(676)])).toHaveLength(1)
  })
})
