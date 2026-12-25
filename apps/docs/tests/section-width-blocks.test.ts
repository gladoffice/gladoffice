// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import type { SectionInfo } from '@gladoffice/docx-engine'
import { sectionGeoms, sectionWidthSpecs, type BlockBox } from '@gladoffice/docs-core/pagination'

const block = (top: number, height: number, extra?: Partial<BlockBox>): BlockBox => ({
  top,
  height,
  ...extra,
})
const sec = (
  over: Partial<SectionInfo['settings']>,
  extra?: Partial<SectionInfo>,
): SectionInfo => ({
  settings: {
    pageWidth: 11906,
    pageHeight: 16838,
    orientation: 'portrait',
    marginTop: 1440,
    marginRight: 1440,
    marginBottom: 1440,
    marginLeft: 1440,
    pageBorder: false,
    columns: 1,
    ...over,
  },
  startType: 'nextPage',
  firstBlockIndex: 0,
  lastBlockIndex: 0,
  sectPrXml: '',
  titlePg: false,
  headerRefs: {},
  footerRefs: {},
  ...extra,
})
const el = (tag = 'p') => document.createElement(tag)

describe('sectionWidthSpecs: floats and blocks of no height', () => {
  it('a float has the room and the place of its section, never a width', () => {
    const secsList = [
      sec({}),
      sec({ pageWidth: 16838, pageHeight: 11906, orientation: 'landscape' }),
    ]
    const float = el()
    const blocks = [
      block(0, 100, { section: 0, el: float, floated: true }),
      block(100, 100, { section: 1, el: el() }),
    ]
    const [spec] = sectionWidthSpecs(blocks, secsList, sectionGeoms(secsList))
    expect(spec.el).toBe(float)
    expect(spec.contentWPx).toBeCloseTo(((11906 - 2880) / 1440) * 96, 1)
    expect(spec.pageDx).toBeCloseTo(((16838 - 11906) / 1440 / 2) * 96, 1)
    expect(spec.widthPx).toBeUndefined()
  })

  it('a block of no height has the width of its section too, a page gap has none', () => {
    const secsList = [
      { ...sec({}), lastBlockIndex: 1 },
      {
        ...sec({ pageWidth: 16838, pageHeight: 11906, orientation: 'landscape' }),
        lastBlockIndex: 4,
      },
    ]
    const root = document.createElement('div')
    const kids = [0, 1, 2, 3].map((i) => {
      const e = el(i === 2 ? 'div' : 'p')
      if (i === 2) e.className = 'page-gap'
      else e.dataset.idx = String(i)
      root.append(e)
      return e
    })
    // a picture in front of the text stands alone at 1 (portrait) and 3 (landscape)
    const blocks = [block(0, 100, { section: 0, el: kids[0] })]
    const specs = sectionWidthSpecs(blocks, secsList, sectionGeoms(secsList))
    expect(specs.map((s) => s.el)).toEqual([kids[0], kids[1], kids[3]])
    expect(specs[1].widthPx).toBeCloseTo(((11906 - 2880) / 1440) * 96, 1)
    expect(specs[2].widthPx).toBeCloseTo(((16838 - 2880) / 1440) * 96, 1)
  })
})
