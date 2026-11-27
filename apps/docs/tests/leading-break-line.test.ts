// SPDX-License-Identifier: Apache-2.0
/** A paragraph opening with a page break (docs/spec/docs-word-fidelity.md, section 4). */
import { expect, it } from 'vitest'
import {
  computeSectionedSlicesF2,
  measureBlocks,
  type BlockBox,
} from '@gladoffice/docs-core/pagination'

const geoms = [{ contentHeight: 200, forceBreak: false }]

// 170px of text, then a heading whose first line holds only the page break (60px,
// sized by the heading's big paragraph mark) and whose text follows on two lines
const heading = (extra: Partial<BlockBox>): BlockBox => ({
  top: 170,
  height: 260,
  lineBoxes: [
    { offsetInBlock: 0, height: 60 },
    { offsetInBlock: 60, height: 100 },
    { offsetInBlock: 160, height: 100 },
  ],
  innerBreaks: [60],
  ...extra,
})

it('the break line of a leading page break stays on the page, never opening a blank one', () => {
  // use_of_force_technical_report_2020-2022_fr: "Section 2" opens with a page break; the
  // break line does not fit below the text of page 14, Word still starts the heading on 15
  const slices = computeSectionedSlicesF2(
    [{ top: 0, height: 170 }, heading({ leadingBreakCut: true })],
    geoms,
    430,
  )
  expect(slices.map((s) => s.start)).toEqual([0, 230])
})

it('measureBlocks marks the cut of a break with no text before it', () => {
  const proto = Range.prototype as unknown as { getClientRects?: () => DOMRect[] }
  const orig = proto.getClientRects
  proto.getClientRects = () =>
    [{ top: 20, height: 20, width: 80, left: 0, right: 80, bottom: 40 }] as DOMRect[]
  const measure = (html: string) => {
    const pm = document.createElement('div')
    const el = document.createElement('p')
    el.innerHTML = html
    el.getBoundingClientRect = () =>
      ({ top: 0, height: 60, bottom: 60, left: 0, right: 100, width: 100 }) as DOMRect
    pm.appendChild(el)
    return measureBlocks(pm, 0, 1).blocks[0]
  }
  try {
    expect(measure('<br class="doc-page-br">Section 2').leadingBreakCut).toBe(true)
    expect(measure('Before<br class="doc-page-br">After').leadingBreakCut).toBeUndefined()
  } finally {
    proto.getClientRects = orig
  }
})

it('a cut after text keeps its line rules: a first segment that does not fit moves', () => {
  const slices = computeSectionedSlicesF2([{ top: 0, height: 170 }, heading({})], geoms, 430)
  expect(slices.map((s) => s.start)).toEqual([0, 170, 230])
})
