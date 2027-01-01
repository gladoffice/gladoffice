// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Injector } from '@univerjs/core'
import { SelectionMoveType, SheetsSelectionsService } from '@univerjs/sheets'

interface Sheet {
  getSheetId(): string
}
interface Workbook {
  getActiveSheet(allowNull: true): Sheet | null
  setActiveSheet(sheet: unknown): void
}
interface SheetTarget extends Sheet {
  getWorkbook?: () => Workbook
  _fWorkbook?: { getId?(): string; setActiveSheet(sheetId: string): unknown }
  _injector?: Injector
}

/// Row/col property commands and SetRangeValuesCommand tail a selection op
/// onto the written sheet, and Univer's ActiveWorksheetController then
/// asynchronously activates whichever sheet the selection landed on.
/// Streaming file content into a background (even hidden) sheet must not
/// steal the active one. The activation runs after the command's promise
/// chain, so a synchronous restore alone loses the race — re-check across
/// the microtask and task queues too. Only a flip TO the patched sheet is
/// undone.
export function keepActiveSheet<T>(worksheet: Sheet, run: () => T): T {
  const facade = worksheet as SheetTarget
  const workbook = facade.getWorkbook?.()
  const before = workbook?.getActiveSheet(true)
  const patchedId = worksheet.getSheetId()
  const unitId = facade._fWorkbook?.getId?.()
  const selections =
    unitId === undefined
      ? undefined
      : facade._injector?.get(SheetsSelectionsService).getWorkbookSelections(unitId)
  const patchedBefore = selections?.getSelectionsOfWorksheet(patchedId)
  const restore = (): void => {
    if (!workbook || !before || before.getSheetId() === patchedId) return
    const current = workbook.getActiveSheet(true)
    if (current && current !== before && current.getSheetId() === patchedId) {
      // Restore through the full SetWorksheetActiveOperation, not the bare
      // model setter: the stray activation also moved the render skeleton's
      // current sheet, and a model-only restore leaves canvas and model
      // pointing at different sheets — resolveRenderedSheetId then "heals"
      // the model back to the patched sheet, making the theft permanent.
      const fWorkbook = facade._fWorkbook
      if (fWorkbook) fWorkbook.setActiveSheet(before.getSheetId())
      else workbook.setActiveSheet(before)
    }
    // The formula bar and the cell editor take the cell of the selection announced last, and
    // would show, and write, the patched sheet's.
    if (
      selections?.getSelectionsOfWorksheet(patchedId) !== patchedBefore &&
      workbook.getActiveSheet(true)?.getSheetId() === before.getSheetId()
    ) {
      const shown = selections?.getSelectionsOfWorksheet(before.getSheetId())
      if (shown?.length)
        selections?.setSelections(before.getSheetId(), shown, SelectionMoveType.ONLY_SET)
    }
  }
  try {
    return run()
  } finally {
    restore()
    queueMicrotask(restore)
    setTimeout(restore, 0)
    setTimeout(restore, 60)
  }
}
