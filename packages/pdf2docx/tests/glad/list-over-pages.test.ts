// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { IrPage, TextBlock } from '../../src/ir'
import { pagesToSaveBlocks } from '../../src/rebuild'

const page = (index: number, blocks: TextBlock[]): IrPage => ({
  index,
  widthPt: 612,
  heightPt: 792,
  rotation: 0,
  blocks,
  degraded: false,
  scanned: false,
  hasStructTree: false,
})
/** an item of the list that starts at 5 on the first page */
const item = (seqId: number, start = 5): TextBlock => ({
  kind: 'text',
  lines: [],
  box: { x0: 72, y0: 700, x1: 200, y1: 712 },
  align: 'left',
  firstLineIndentPt: 0,
  dir: 'ltr',
  list: { kind: 'ordered', level: 0, seqId, start, style: 'dot', marker: '5.' },
})

describe('a numbered list over a page break', () => {
  it('goes on counting on the next page: one numbering, not a new start at 5', () => {
    const { blocks, numbering } = pagesToSaveBlocks([
      page(0, [item(0), item(0)]),
      page(1, [item(0)]),
      page(2, [item(1, 1)]),
    ])
    const ids = blocks.flatMap((b) => (b.kind === 'generated' && b.block.list?.numId) || [])
    expect(ids).toEqual([ids[0], ids[0], ids[0], ids[3]])
    expect(ids[3]).not.toBe(ids[0])
    expect(numbering?.restartNums?.map((n) => n.startOverrides?.[0])).toEqual([5, 1])
  })
})
