// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { generateParagraphXml, type GenerateContext } from '../src/index'

const CTX: GenerateContext = {
  headingStyleIds: new Map([[1, 'Heading1']]),
  allocateHyperlinkRel: () => 'rId999',
}

/** the text Word's REF returns: w:t between the bookmark's start and its end */
function enclosed(xml: string, name: string): string {
  const id = new RegExp(`<w:bookmarkStart w:id="(\\d+)" w:name="${name}"/>`).exec(xml)?.[1]
  const start = xml.indexOf(`w:name="${name}"`)
  const end = xml.indexOf(`<w:bookmarkEnd w:id="${id}"/>`)
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  return [...xml.slice(start, end).matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)]
    .map((m) => m[1])
    .join('')
}

describe('bookmark range', () => {
  it("a bookmark encloses its paragraph's runs", () => {
    const xml = generateParagraphXml(
      {
        type: 'heading',
        level: 1,
        bookmarks: ['sec_costs'],
        runs: [{ text: 'Costs and ' }, { text: 'benefits', bold: true }],
      },
      CTX,
    )
    expect(enclosed(xml, 'sec_costs')).toBe('Costs and benefits')
  })

  it("a caption's bookmark encloses its label and number", () => {
    const xml = generateParagraphXml(
      {
        type: 'paragraph',
        bookmarks: ['tbl_costs'],
        runs: [
          { text: 'Table ' },
          { text: '1', instrField: 'SEQ Table \\* ARABIC', fldDirty: true },
          { text: '. Five-year cost of each option.' },
        ],
      },
      CTX,
    )
    expect(enclosed(xml, 'tbl_costs')).toBe('Table 1')
    expect(xml).toContain('Five-year cost')
  })

  it('a caption under a comment keeps one comment range', () => {
    const xml = generateParagraphXml(
      {
        type: 'paragraph',
        bookmarks: ['tbl_costs'],
        runs: [
          { text: 'Table ', commentIds: ['7'] },
          { text: '1', instrField: 'SEQ Table \\* ARABIC', commentIds: ['7'] },
          { text: '. Costs.', commentIds: ['7'] },
        ],
      },
      CTX,
    )
    expect(enclosed(xml, 'tbl_costs')).toBe('Table 1')
    expect(xml.match(/<w:commentRangeStart w:id="7"\/>/g)).toHaveLength(1)
    expect(xml.match(/<w:commentRangeEnd w:id="7"\/>/g)).toHaveLength(1)
  })

  it("Word's heading bookmarks enclose the whole heading, past a hidden SEQ", () => {
    const xml = generateParagraphXml(
      {
        type: 'heading',
        level: 1,
        hiddenBookmarks: ['_Toc123'],
        runs: [{ text: '', instrField: 'SEQ Figure \\h \\r 0' }, { text: 'Results' }],
      },
      CTX,
    )
    expect(enclosed(xml, '_Toc123')).toBe('Results')
  })
})
