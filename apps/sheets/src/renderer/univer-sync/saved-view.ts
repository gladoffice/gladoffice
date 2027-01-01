// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Open where the file was saved
import { ICommandService } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import {
  getPrimaryForRange,
  SetSelectionsOperation,
  SheetsSelectionsService,
} from '@univerjs/sheets'
import { SheetScrollManagerService } from '@univerjs/sheets-ui'
import type { WorkbookFile } from '../../shared/desktop-api'
import type { UniverRuntime } from '../univer-state'

type Workbook = NonNullable<ReturnType<UniverRuntime['univerAPI']['getActiveWorkbook']>>

/** Selects every sheet's saved cell and keeps its place for when the sheet is shown. Gives the
 *  place of the sheet shown now, which the caller scrolls to. */
export function restoreSavedViews(
  runtime: UniverRuntime,
  workbook: Workbook,
  file: WorkbookFile,
): { row: number; column: number } | undefined {
  const injector = runtime.univer.__getInjector()
  const unitId = workbook.getId()
  const active = workbook.getActiveSheet()?.getSheetId()
  // none yet when the file opens while the grid starts
  const render = injector.get(IRenderManagerService).getRenderById(unitId)
  let shown: { row: number; column: number } | undefined
  for (const { id, savedView, rightToLeft } of file.sheets) {
    const sheet = workbook.getSheetBySheetId(id)?.getSheet()
    if (!sheet || !savedView) continue
    const { row, column, topRow, topColumn } = savedView
    if (row < sheet.getRowCount() && column < sheet.getColumnCount()) {
      const range = { startRow: row, endRow: row, startColumn: column, endColumn: column }
      const selections = [{ range, primary: getPrimaryForRange(range, sheet), style: null }]
      // the command would also take the grid to the sheet, hidden ones too
      if (id === active)
        injector
          .get(ICommandService)
          .syncExecuteCommand(SetSelectionsOperation.id, { unitId, subUnitId: id, selections })
      else
        injector
          .get(SheetsSelectionsService)
          .getWorkbookSelections(unitId)
          .setSelectionsOfWorksheet(id, selections)
    }
    // the grid counts a mirrored sheet's place from its other edge
    if (rightToLeft) continue
    if (id === active) shown = { row: topRow, column: topColumn }
    const { xSplit, ySplit } = sheet.getFreeze()
    render?.with(SheetScrollManagerService).setValidScrollState({
      unitId,
      sheetId: id,
      sheetViewStartRow: Math.max(0, topRow - ySplit),
      sheetViewStartColumn: Math.max(0, topColumn - xSplit),
      offsetX: 0,
      offsetY: 0,
    })
  }
  return shown
}
