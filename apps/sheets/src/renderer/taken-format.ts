// SPDX-License-Identifier: Apache-2.0
// The number format a formula takes over from the cells it reads (docs/spec/editors/spreadsheet.md,
// Formats a formula takes over). Univer gives it to the grid with the result, outside the journal
// and the undo steps.
import { IUndoRedoService, type ICellData } from '@univerjs/core'
import type { RefObject } from 'react'
import { SET_RANGE_VALUES_MUTATION } from './app-constants'
import type { pendingEditsReporter } from './app/save-status'
import { journalSize } from './edit-journal'
import { journalSuppression, type LazyWorkbookState, type UniverRuntime } from './univer-state'

export function installTakenFormats(
  runtime: UniverRuntime,
  lazyWorkbookRef: RefObject<LazyWorkbookState | null>,
  setPendingEdits: ReturnType<typeof pendingEditsReporter>,
) {
  return runtime.univerAPI.addEvent(runtime.univerAPI.Event.BeforeCommandExecute, (event) => {
    const journal = lazyWorkbookRef.current?.editJournal
    if (event.id !== SET_RANGE_VALUES_MUTATION || !journal || journalSuppression.active) return
    const { subUnitId, cellValue } = event.params as {
      subUnitId: string
      cellValue?: Record<number, Record<number, ICellData | null> | null>
    }
    const entries = journal.cells.get(subUnitId)
    const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(subUnitId)?.getSheet()
    if (!entries || !sheet) return
    const result = (event.options as { fromFormula?: boolean } | undefined)?.fromFormula
    const step = runtime.univer.__getInjector().get(IUndoRedoService).pitchTopUndoElement()
    if (!result && !step?.undoMutations.some(({ params }) => params === event.params)) return
    let taken = false
    for (const [row, line] of Object.entries(cellValue ?? {}))
      for (const [column, cell] of Object.entries(line ?? {})) {
        const entry = entries.get(`${row}:${column}`)
        if (!cell || !entry?.formula) continue
        const style = typeof cell.s === 'object' ? cell.s : null
        if (!result) {
          // the whole cell from before the format came: Undo takes that away too
          if ('f' in cell && style && !style.n && sheet.getCellStyle(+row, +column)?.n)
            cell.s = { ...style, n: null }
          continue
        }
        const own = sheet.getComposedCellStyle(+row, +column).n?.pattern
        const saved = entry.style?.numberFormat
        // the cell's, its column's or row's, and General chosen for the formula stay
        if (own || saved) delete cell.s
        const numberFormat = own || style?.n?.pattern
        if (saved || !numberFormat) continue
        entries.set(`${row}:${column}`, { ...entry, style: { ...entry.style, numberFormat } })
        taken = true
      }
    // a save may have been made between the formula and its result
    if (taken) setPendingEdits(journalSize(journal), '', 'format taken by a formula')
  })
}
