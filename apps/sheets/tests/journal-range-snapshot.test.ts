// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// After cells moved, the journal has them as the grid shows them, so that a window read again from
// the file shows them too; the save gets only what the user wrote (docs/spec/editors/spreadsheet.md,
// Moved cells).
import { describe, expect, it } from 'vitest'

import {
  createEditJournal,
  journalSize,
  recordSetRangeValues,
  toSaveEdits,
} from '../src/renderer/edit-journal'
import { journalShownRange } from '../src/renderer/univer-sync'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'

const POOL: Record<string, Record<string, unknown>> = {
  red: { bg: { rgb: '#FF0000' } },
  blue: { bg: { rgb: '#0000FF' }, bl: 1 },
}

function fakeRuntime(cells: ({ v: unknown; s?: unknown } | null)[][]): UniverRuntime {
  const worksheet = {
    getRange: (row: number, _column: number, rows: number) => ({
      getCellDatas: () => cells.slice(row, row + rows),
    }),
    getSheet: () => ({ getCellMatrix: () => null }),
  }
  const workbook = {
    getSheetBySheetId: () => worksheet,
    getWorkbook: () => ({
      getStyles: () => ({
        getStyleByCell: (cell: { s?: unknown }) =>
          typeof cell.s === 'string' ? POOL[cell.s] : cell.s,
      }),
    }),
  }
  return {
    univerAPI: { getActiveWorkbook: () => workbook },
    univer: { __getInjector: () => ({ get: () => ({ moveFormulaRefOffset: (f: string) => f }) }) },
  } as unknown as UniverRuntime
}

function shown(cells: ({ v: unknown; s?: unknown } | null)[][], journal = createEditJournal()) {
  journalShownRange(fakeRuntime(cells), { editJournal: journal } as LazyWorkbookState, 'sheet-1', {
    startRow: 0,
    endRow: cells.length - 1,
    startColumn: 0,
    endColumn: cells[0]!.length - 1,
  })
  return journal
}
const entry = (journal: ReturnType<typeof createEditJournal>, key: string) =>
  journal.cells.get('sheet-1')!.get(key)

describe('journalShownRange', () => {
  it('has every cell as it is shown, and gives the save none the user did not write', () => {
    const journal = shown([[{ v: 'c', s: 'blue' }], [{ v: null, s: 'red' }], [null]])
    expect(entry(journal, '0:0')).toMatchObject({
      value: 'c',
      styleReset: true,
      style: { fillColor: '#0000FF', bold: true },
      own: null,
    })
    expect(entry(journal, '1:0')).toMatchObject({ style: { fillColor: '#FF0000' }, own: null })
    expect(entry(journal, '2:0')).toMatchObject({ value: null, styleReset: true, own: null })
    expect(toSaveEdits(journal)).toEqual([])
    expect(journalSize(journal)).toBe(0)
  })

  it('saves what the user wrote, before and after, without the style that is only shown', () => {
    const journal = createEditJournal()
    recordSetRangeValues(journal, 'sheet-1', { 0: { 0: { v: 'typed' } } })
    shown([[{ v: 'typed', s: 'red' }], [{ v: 'file', s: 'red' }]], journal)
    recordSetRangeValues(journal, 'sheet-1', { 1: { 0: { v: 'typed later' } } })
    expect(toSaveEdits(journal)).toEqual([
      expect.objectContaining({ row: 0, column: 0, writeValue: true, value: 'typed' }),
      expect.objectContaining({ row: 1, column: 0, writeValue: true, value: 'typed later' }),
    ])
    for (const edit of toSaveEdits(journal)) {
      expect(edit.style).toBeUndefined()
      expect(edit.styleReset).toBeUndefined()
    }
  })

  it('takes a range of any size', () => {
    // 21,000 rows x 10 columns: over the 200,000 cells one batch holds
    const rows = 21_000
    const columns = 10
    const cells = Array.from({ length: rows }, (_, row) =>
      Array.from({ length: columns }, (_, column) => ({ v: rows - row + column })),
    )
    const journal = shown(cells)
    expect(journal.cells.get('sheet-1')!.size).toBe(rows * columns)
    expect(entry(journal, '0:0')).toMatchObject({ value: rows })
    expect(entry(journal, `${rows - 1}:${columns - 1}`)).toMatchObject({ value: columns })
  })
})
