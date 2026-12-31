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

/** Whether a calculation has written the cell as a part of an array that keeps its area. The mark
 *  has the value from before, for when the array is held again. */
export const isArrayResult = (cell: Nullable<ICellData>): boolean => !!cell?.custom?.inArray

/** Whether the cell has what ends with another content: the file's value, or a placed picture. */
export const hasOwnContent = (cell: Nullable<ICellData>): boolean =>
  isHeld(cell) || !!cell?.custom?.picture

/** What else is kept with such a cell; null for nothing. */
export function withoutHold({ custom }: ICellData): ICellData['custom'] {
  const { held: _, picture: _picture, inArray: _inArray, ...rest } = custom ?? {}
  return Object.keys(rest).length > 0 ? rest : null
}

type HeldArea = NonNullable<WorkbookSaveRequest['heldCells']>[number]

/** Where cells with stored results stand now, grouped by column. */
export function cellAreas(
  runtime: UniverRuntime | null,
  { formulaMode, flags }: LazyWorkbookState,
  keep: (cell: Nullable<ICellData>, sheet: string, row: number, column: number) => boolean,
): HeldArea[] {
  // a large workbook holds every formula, also those whose value an edit has changed
  if (!formulaMode || !flags.preloadComplete) return []
  return (runtime?.univerAPI.getActiveWorkbook()?.getSheets() ?? []).flatMap((sheet) => {
    const sheetId = sheet.getSheetId()
    const areas: HeldArea[] = []
    const lowest = new Map<number, HeldArea>()
    const cells = sheet.getSheet().getCellMatrix()
    cells.forValue((row, column, cell) => {
      if (!keep(cell, sheetId, row, column)) return
      const above = lowest.get(column)
      if (above?.endRow === row - 1) return void (above.endRow = row)
      const area = { sheetId, startRow: row, endRow: row, startColumn: column, endColumn: column }
      lowest.set(column, area)
      areas.push(area)
    })
    return areas
  })
}
