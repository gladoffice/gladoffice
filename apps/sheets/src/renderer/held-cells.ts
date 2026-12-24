// SPDX-License-Identifier: Apache-2.0
// Cells whose formula stays in the file: the grid has the value the file gave it, as our engine
// does not compute the formula the way Excel does, and in a large workbook none at all. The mark
// goes where the whole cell goes, an undo included (docs/spec/editors/spreadsheet.md, Held values).
import type { ICellData, Nullable } from '@univerjs/core'
import type { WorkbookRangeResult, WorkbookSaveRequest } from '../shared/desktop-api'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

const HELD = { held: true }

/** A cell read from the file, or what is left of one whose formula would take too long here. */
export type GridCell = WorkbookRangeResult['cells'][number] & { readonly held?: true }

export const hold = (cell: ICellData): ICellData => ({
  ...cell,
  custom: cell.custom ? { ...cell.custom, ...HELD } : HELD,
})

export const isHeld = (cell: unknown): boolean =>
  (cell as Nullable<ICellData>)?.custom?.held === true

/** What else is kept with a held cell; null for nothing. */
export function withoutHold({ custom }: ICellData): ICellData['custom'] {
  const { held: _, ...rest } = custom ?? {}
  return Object.keys(rest).length > 0 ? rest : null
}

/** Where the held cells stand now: the save leaves them the file's values. */
export function heldCells(
  runtime: UniverRuntime | null,
  { formulaMode, flags }: LazyWorkbookState,
): NonNullable<WorkbookSaveRequest['heldCells']> {
  // a large workbook holds every formula, also those whose value an edit has changed
  if (!formulaMode || !flags.preloadComplete) return []
  return (runtime?.univerAPI.getActiveWorkbook()?.getSheets() ?? []).flatMap((sheet) => {
    const sheetId = sheet.getSheetId()
    const areas: NonNullable<WorkbookSaveRequest['heldCells']> = []
    const lowest = new Map<number, (typeof areas)[number]>()
    sheet
      .getSheet()
      .getCellMatrix()
      .forValue((row, column, cell) => {
        if (!isHeld(cell)) return
        const above = lowest.get(column)
        if (above?.endRow === row - 1) above.endRow = row
        else {
          const area = {
            sheetId,
            startRow: row,
            endRow: row,
            startColumn: column,
            endColumn: column,
          }
          lowest.set(column, area)
          areas.push(area)
        }
      })
    return areas
  })
}
