// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { WrapStrategy, type ICellData, type IWorksheetData } from '@univerjs/core'
import { delimitedSaveWouldLose } from '../src/renderer/delimited-save'

const sheet = (cell: ICellData = { v: 'plain' }): Partial<IWorksheetData> => ({
  cellData: { 0: { 0: cell } },
})

describe('delimited save loss check', () => {
  it('single-sheet plain values need no delimited warning', () => {
    expect(delimitedSaveWouldLose([sheet()])).toBe(false)
    expect(delimitedSaveWouldLose([sheet({ v: 2, s: { bg: null } })])).toBe(false)
    expect(delimitedSaveWouldLose([sheet({ v: 2, s: { tb: WrapStrategy.CLIP } })])).toBe(false)
    const baseline = { ff: 'Calibri', fs: 11 }
    expect(delimitedSaveWouldLose([sheet({ v: 2, s: baseline })], {}, false, [baseline])).toBe(
      false,
    )
    expect(
      delimitedSaveWouldLose([
        sheet({
          p: {
            id: 'plain',
            documentStyle: {},
            body: { dataStream: 'line1\nline2\r\n' },
          },
        }),
      ]),
    ).toBe(false)
  })

  it('formulas, another sheet and styles need a delimited warning', () => {
    expect(delimitedSaveWouldLose([sheet({ f: '=1+1', v: 2 })])).toBe(true)
    expect(delimitedSaveWouldLose([sheet(), sheet()])).toBe(true)
    expect(delimitedSaveWouldLose([sheet({ v: 'bold', s: { bl: 1 } })])).toBe(true)
    expect(delimitedSaveWouldLose([sheet({ v: 2, s: { n: { pattern: '0.00' } } })])).toBe(true)
    expect(delimitedSaveWouldLose([sheet({ v: 2, s: 'bold' })], { bold: { bl: 1 } })).toBe(true)
  })

  it('non-value workbook features need a delimited warning', () => {
    expect(
      delimitedSaveWouldLose([
        { ...sheet(), mergeData: [{ startRow: 0, endRow: 0, startColumn: 0, endColumn: 1 }] },
      ]),
    ).toBe(true)
    expect(delimitedSaveWouldLose([{ ...sheet(), columnData: { 0: { s: { bl: 1 } } } }])).toBe(true)
    expect(delimitedSaveWouldLose([sheet()], {}, true)).toBe(true)
  })
})
