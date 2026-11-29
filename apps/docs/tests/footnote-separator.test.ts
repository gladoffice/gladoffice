// SPDX-License-Identifier: Apache-2.0
/** The footnote separator line a page reserves (docs/spec/docs-word-fidelity.md, section 5). */
import { expect, it } from 'vitest'
import { computeSectionedSlicesF2, type BlockBox } from '@gladoffice/docs-core/pagination'

// 100px of text, then a 60px paragraph whose 20px note shares its page
const blocks = (): BlockBox[] => [
  { top: 0, height: 100 },
  { top: 100, height: 80, footnoteExtraPx: 20 },
]

it('the page reserves the separator line of the document, not a fixed strip', () => {
  // 100 + 80 + the default 16px strip fit the 200px page
  const fixed = computeSectionedSlicesF2(blocks(), [{ contentHeight: 200, forceBreak: false }], 180)
  expect(fixed.map((s) => s.start)).toEqual([0])
  // a separator paragraph of Normal (12pt, 1.15 lines, 10pt after) takes about 34px
  const own = computeSectionedSlicesF2(
    blocks(),
    [{ contentHeight: 200, forceBreak: false, noteSepPx: 34 }],
    180,
  )
  expect(own.map((s) => s.start)).toEqual([0, 100])
})

it('consecutive empty body paragraphs move when the first cannot fit above footnotes', () => {
  const page = [{ contentHeight: 200, forceBreak: false }]
  const body = { top: 0, height: 162, footnoteExtraPx: 32 }
  const paragraph = { top: 130, height: 32, lineLeadPx: 7, spaceAfterPx: 10 }
  const empty = { ...paragraph, emptyPara: true }
  const nextEmpty = { ...empty, top: 162 }

  expect(computeSectionedSlicesF2([body, empty, nextEmpty], page, 194).map((s) => s.start)).toEqual(
    [0, 130],
  )
  expect(computeSectionedSlicesF2([body, empty], page, 162).map((s) => s.start)).toEqual([0])
  expect(
    computeSectionedSlicesF2([body, paragraph, nextEmpty], page, 194).map((s) => s.start),
  ).toEqual([0, 162])
  expect(
    computeSectionedSlicesF2([{ top: 0, height: 130 }, empty, nextEmpty], page, 194).map(
      (s) => s.start,
    ),
  ).toEqual([0])
})
