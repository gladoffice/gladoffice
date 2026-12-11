// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { resolveSheetRanges, SheetRefError } from '../src/sheet-refs'

const SHEETS = [
  { id: 's1', name: 'Expenses' },
  { id: 's2', name: 'My Sheet' },
]

describe('sheet-qualified ranges', () => {
  it('a listRef range keeps its sheet, quoted as a formula needs it', () => {
    const list = (range: string) =>
      resolveSheetRanges(
        { op: 'set_data_validation', validation: { kind: 'listRef', range } },
        SHEETS,
      ).validation
    expect(list('My Sheet!A1:A5')).toEqual({ kind: 'listRef', range: "'My Sheet'!A1:A5" })
    expect(list("'my sheet'!$a$1:$a$5")).toEqual({ kind: 'listRef', range: "'My Sheet'!A1:A5" })
    expect(list('Expenses!B2:B4')).toEqual({ kind: 'listRef', range: 'Expenses!B2:B4' })
    expect(list('B2:B4')).toEqual({ kind: 'listRef', range: 'B2:B4' })
  })

  it('a pivot source names its sheet, which must agree with the op', () => {
    expect(resolveSheetRanges({ op: 'addPivot', sourceRange: 'Expenses!A1:C4' }, SHEETS)).toEqual({
      op: 'addPivot',
      sourceRange: 'A1:C4',
      sheetId: 's1',
    })
    expect(() =>
      resolveSheetRanges({ op: 'add_pivot', sheetId: 's2', sourceRange: 'Expenses!A1:C4' }, SHEETS),
    ).toThrow("names sheet Expenses but the op's sheet is My Sheet")
  })

  it("a chart's data range names its sheet; columns apart are refused with the fix", () => {
    expect(resolveSheetRanges({ op: 'addChart', dataRange: "'My Sheet'!A7:B10" }, SHEETS)).toEqual({
      op: 'addChart',
      dataRange: 'A7:B10',
      sheetId: 's2',
    })
    expect(
      resolveSheetRanges({ op: 'add_chart', sheetId: 's1', dataRange: 'A1:B4' }, SHEETS),
    ).toEqual({ op: 'add_chart', sheetId: 's1', dataRange: 'A1:B4' })
    expect(() =>
      resolveSheetRanges({ op: 'addChart', sheetId: 's1', dataRange: 'My Sheet!A1:B4' }, SHEETS),
    ).toThrow("names sheet My Sheet but the op's sheet is Expenses")
    expect(() => resolveSheetRanges({ op: 'addChart', dataRange: 'A1:A5,C1:C5' }, SHEETS)).toThrow(
      /one block of cells.*editChart seriesData/,
    )
  })

  it('a missing sheet or a malformed range is refused in words', () => {
    const missing = () =>
      resolveSheetRanges({ op: 'addPivot', sourceRange: 'Expense!A1:C4' }, SHEETS)
    expect(missing).toThrow('sheet not found: Expense (did you mean "Expenses"?)')
    try {
      missing()
    } catch (error) {
      expect(error).toBeInstanceOf(SheetRefError)
      expect(error).toMatchObject({ sheet: 'Expense', guess: 'Expenses' })
    }
    expect(() => resolveSheetRanges({ op: 'addPivot', sourceRange: 'A1:C' }, SHEETS)).toThrow(
      'expected a cell or range such as A1:E10 or Sheet!A1:E10',
    )
  })
})
