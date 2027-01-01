// SPDX-License-Identifier: Apache-2.0
/**
 * Column breaks inside a paragraph (docs-word-fidelity.md section 4): the text
 * before the break stays in its column, the text after it opens the next one.
 */
import { describe, expect, it } from 'vitest'
import {
  computeSectionedSlicesF2,
  measureBlocks,
  type BlockBox,
} from '@gladoffice/docs-core/pagination'

const lineBlock = (top: number, heights: number[], extra?: Partial<BlockBox>): BlockBox => {
  let offset = 0
  const lineBoxes = heights.map((h) => {
    const lb = { offsetInBlock: offset, height: h }
    offset += h
    return lb
  })
  return { top, height: offset, lineBoxes, spaceBeforePx: 0, spaceAfterPx: 0, ...extra }
}

describe('mid-paragraph column breaks (innerColBreaks)', () => {
  const twoCol = [{ contentHeight: 200, forceBreak: false, cols: 2 }]

  it('an overlong keep-next chain moves its head before honoring its trailing column break', () => {
    const blocks = [
      lineBlock(0, [40]),
      lineBlock(40, [60, 60], { keepNext: true, colBreakAfter: true }),
      lineBlock(160, [50, 50], { keepNext: true }),
      lineBlock(260, [10]),
    ]
    const pages = computeSectionedSlicesF2(blocks, twoCol, 270)
    expect(pages.map((page) => page.regions![0].columns.map((col) => col.start))).toEqual([
      [0, 40],
      [160],
    ])
  })

  it('a column break inside a paragraph moves the text after it to the next column', () => {
    // 4 lines; the break ends line 2, so lines 3-4 open column 2
    const para = lineBlock(0, [20, 20, 20, 20], { innerColBreaks: [40] })
    const slices = computeSectionedSlicesF2([para], twoCol, 80)
    expect(slices).toHaveLength(1)
    expect(slices[0].regions![0].columns.map((c) => [c.start, c.end])).toEqual([
      [0, 40],
      [40, 80],
    ])
  })

  it('from the last column the column break turns the page', () => {
    const first = lineBlock(0, [20], { colBreakAfter: true })
    const para = lineBlock(20, [20, 20, 20], { innerColBreaks: [20] })
    const slices = computeSectionedSlicesF2([first, para], twoCol, 80)
    expect(slices.map((s) => s.start)).toEqual([0, 40])
  })

  it('in a single-column section the column break turns the page', () => {
    const para = lineBlock(0, [20, 20, 20], { innerColBreaks: [20] })
    const slices = computeSectionedSlicesF2([para], [{ contentHeight: 200, forceBreak: false }], 60)
    expect(slices.map((s) => [s.start, s.end])).toEqual([
      [0, 20],
      [20, 60],
    ])
  })

  it.each([
    ['text on both sides', 'A paragraph split<br class="doc-col-br"> by a column break'],
    ['a picture before it', '<img src="a.png"><br class="doc-col-br"> by a column break'],
    ['a picture behind it', 'A paragraph split<br class="doc-col-br"><img src="a.png">'],
  ])(
    'measureBlocks reports a column break with %s as an inner cut, not a break after the paragraph',
    (_, html) => {
      const proto = Range.prototype as unknown as { getClientRects?: () => DOMRect[] }
      const orig = proto.getClientRects
      proto.getClientRects = () =>
        [{ top: 40, height: 20, width: 80, left: 0, right: 80, bottom: 60 }] as DOMRect[]
      try {
        const pm = document.createElement('div')
        const el = document.createElement('p')
        el.innerHTML = html
        el.getBoundingClientRect = () =>
          ({ top: 0, height: 80, bottom: 80, left: 0, right: 100, width: 100 }) as DOMRect
        pm.appendChild(el)
        const b = measureBlocks(pm, 0, 1).blocks[0]
        expect(b.innerColBreaks).toEqual([40])
        expect(b.colBreakAfter).toBeUndefined()
        expect(b.colBreakBefore).toBeUndefined()
      } finally {
        proto.getClientRects = orig
      }
    },
  )
})
