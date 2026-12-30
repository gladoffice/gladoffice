// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import type { Rect } from '../../src/geometry'
import type { IrPage, Line, TableBlock, TextBlock } from '../../src/ir'
import { ptToColumnChars, rebuildXlsx } from '../../src/rebuild-xlsx/rebuild'

const line = (text: string, box: Rect): Line => ({
  spans: [
    {
      text,
      box,
      fontSize: 11,
      fontFamily: 'Helvetica',
      bold: false,
      italic: false,
      color: '000000',
      dir: 'ltr',
      script: 'latin',
    },
  ],
  box,
  baseline: box.y0 + 2,
  endsWithHyphen: false,
})

function text(lines: string[], x0: number, x1: number, y1: number): TextBlock {
  const at = (i: number): Rect => ({ x0, x1, y1: y1 - 14 * i, y0: y1 - 14 * (i + 1) })
  return {
    kind: 'text',
    lines: lines.map((l, i) => line(l, at(i))),
    box: { x0, x1, y1, y0: y1 - 14 * lines.length },
    align: 'left',
    firstLineIndentPt: 0,
    dir: 'ltr',
  }
}

const page = (blocks: IrPage['blocks']): IrPage => ({
  index: 0,
  widthPt: 612,
  heightPt: 792,
  rotation: 0,
  blocks,
  degraded: false,
  scanned: false,
  hasStructTree: false,
})

it('a column of running text is as wide as its paragraphs', async () => {
  const { sheets } = await rebuildXlsx([
    page([
      text(['A heading of one line'], 72, 500, 700),
      text(['The first line of a paragraph', 'and its second'], 72, 372, 660),
      text(['An indented paragraph', 'of two lines'], 120, 320, 600),
    ]),
  ])
  const widths = sheets[0]!.colWidths!
  // a single line runs on over the empty cells beside it and needs no width
  expect(widths[0]).toBeCloseTo(ptToColumnChars(330), 6)
  expect(widths[1]).toBeCloseTo(ptToColumnChars(220), 6)
})

it('running text does not widen the columns of a table', async () => {
  const box: Rect = { x0: 72, x1: 172, y0: 480, y1: 500 }
  const table: TableBlock = {
    kind: 'table',
    box,
    colWidthsPt: [50, 50],
    rows: [
      [
        { box: { ...box, x1: 122 }, gridSpan: 1, blocks: [text(['a'], 72, 122, 500)] },
        { box: { ...box, x0: 122 }, gridSpan: 1, blocks: [text(['b'], 122, 172, 500)] },
      ],
    ],
  }
  const { sheets } = await rebuildXlsx([page([text(['One', 'two'], 72, 372, 660), table])])
  expect(sheets[0]!.colWidths![0]).toBeCloseTo(ptToColumnChars(50), 6)
})
