// SPDX-License-Identifier: Apache-2.0
/**
 * Section starts (docs-word-fidelity.md section 4): a section without w:type is
 * a next-page section, also after block-less leading sections.
 */
import { describe, expect, it } from 'vitest'
import type { SectionInfo } from '@gladoffice/docx-engine'
import {
  computeSectionedSlicesF2,
  markPagesBefore,
  type BlockBox,
  type SectionGeom,
} from '@gladoffice/docs-core/pagination'

const block = (top: number, height: number, extra?: Partial<BlockBox>): BlockBox => ({
  top,
  height,
  ...extra,
})

describe('next-page section after block-less leading sections', () => {
  it('a final section without a type after a continuous section starts a new page', () => {
    // fdo81380: section 0 and the continuous section 1 are lone sectPr
    // paragraphs; the last sectPr has no w:type (next page), so Word opens
    // page 2 for the last paragraph
    const geoms: SectionGeom[] = [
      { contentHeight: 200, forceBreak: true },
      { contentHeight: 200, forceBreak: false, startType: 'continuous' },
      { contentHeight: 200, forceBreak: true },
    ]
    const slices = computeSectionedSlicesF2([block(0, 20, { section: 2 })], geoms, 20)
    expect(slices.map((s) => [s.start, s.section])).toEqual([
      [0, 0],
      [0, 2],
    ])
  })

  it('continuous sections all the way keep the first content on page 1', () => {
    const geoms: SectionGeom[] = [
      { contentHeight: 200, forceBreak: true },
      { contentHeight: 200, forceBreak: false, startType: 'continuous' },
      { contentHeight: 200, forceBreak: false, startType: 'continuous' },
    ]
    const slices = computeSectionedSlicesF2([block(0, 20, { section: 2 })], geoms, 20)
    expect(slices).toHaveLength(1)
  })
})

describe('a page break ending the paragraph that closes a section', () => {
  it('with splitPgBreakAndParaMark the paragraph mark takes a page of its own', () => {
    // Rec2013_023: the contents section ends in "…<w:br w:type="page"/>" + sectPr;
    // Word moves the mark (and the section break) to the next page, a blank
    // page iv, and the next section opens one page later
    const geoms: SectionGeom[] = [
      { contentHeight: 200, forceBreak: true },
      { contentHeight: 200, forceBreak: true },
    ]
    const sections = [{ lastBlockIndex: 3 }, { lastBlockIndex: 9 }] as unknown as SectionInfo[]
    const xml = '<w:p><w:pPr><w:sectPr/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>'
    markPagesBefore(geoms, sections, (i) => (i === 3 ? xml : undefined))
    expect(geoms[1].markPageBefore).toBe(true)
    // the break paragraph is a zero-height chip: only the contents line is measured
    const slices = computeSectionedSlicesF2(
      [block(0, 20, { section: 0 }), block(20, 20, { section: 1 })],
      geoms,
      40,
    )
    expect(slices.map((s) => [s.start, s.section])).toEqual([
      [0, 0],
      [20, 0],
      [20, 1],
    ])
  })

  it('with splitPgBreakAndParaMark the line of a page break alone never opens a blank page', () => {
    // floattable-header: 1.6 pt are missing below 53 lines and a header of 14 pt
    const pagesOf = (setting: boolean) => {
      const geoms: SectionGeom[] = [{ contentHeight: 200, forceBreak: false }]
      if (setting) markPagesBefore(geoms, [], () => undefined)
      const alone = block(190, 20, { breakOnlyLineH: 20, breakAfter: true })
      const blocks = [block(0, 190), alone, block(210, 50)]
      return computeSectionedSlicesF2(blocks, geoms, 260).map((s) => s.start)
    }
    expect(pagesOf(true)).toEqual([0, 210])
    expect(pagesOf(false)).toEqual([0, 190, 210])
  })

  it('without the setting the break and the section start turn one page', () => {
    const geoms: SectionGeom[] = [
      { contentHeight: 200, forceBreak: true },
      { contentHeight: 200, forceBreak: true },
    ]
    const slices = computeSectionedSlicesF2(
      [block(0, 20, { section: 0, breakAfter: true }), block(20, 20, { section: 1 })],
      geoms,
      40,
    )
    expect(slices.map((s) => [s.start, s.section])).toEqual([
      [0, 0],
      [20, 1],
    ])
  })

  it('text after the last page break keeps the mark on its line', () => {
    const geoms: SectionGeom[] = [
      { contentHeight: 200, forceBreak: true },
      { contentHeight: 200, forceBreak: true },
    ]
    const sections = [{ lastBlockIndex: 0 }, { lastBlockIndex: 1 }] as unknown as SectionInfo[]
    const xml = '<w:p><w:r><w:br w:type="page"/></w:r><w:r><w:t>after</w:t></w:r></w:p>'
    markPagesBefore(geoms, sections, () => xml)
    expect(geoms[1].markPageBefore).toBeUndefined()
  })
})
