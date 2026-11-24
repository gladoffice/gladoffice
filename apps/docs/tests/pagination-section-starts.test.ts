// SPDX-License-Identifier: Apache-2.0
/**
 * Section starts (docs-word-fidelity.md section 4): a section without w:type is
 * a next-page section, also after block-less leading sections.
 */
import { describe, expect, it } from 'vitest'
import {
  computeSectionedSlicesF2,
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
