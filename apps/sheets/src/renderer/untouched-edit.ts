// SPDX-License-Identifier: Apache-2.0
// Closing the cell editor without a change never changes the cell (docs/spec/editors/
// spreadsheet.md, Cell writes). Univer reads the editor's text again on every close, so F2 and
// Enter on the text "007" made it the number 7. The text alone cannot tell: "100" typed over the
// text "100" is meant to become a number.
import { AFTER_CELL_EDIT, SheetInterceptorService } from '@univerjs/sheets'
import { IEditorBridgeService } from '@univerjs/sheets-ui'

import type { UniverRuntime } from './univer-state'

export function installUntouchedEdit(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const { writeCellInterceptor } = injector.get(SheetInterceptorService)
  const dispose = writeCellInterceptor.intercept(AFTER_CELL_EDIT, {
    // before the Region (10) and the number formats read the text
    priority: 20,
    handler: (cell, { worksheet, row, col }, next) => {
      const raw = worksheet.getCellRaw(row, col)
      if (
        !raw ||
        raw.f ||
        raw.si ||
        injector.get(IEditorBridgeService).getEditorDirty() ||
        // the flag is reset by a double click on a cell while a formula is typed, and is not set
        // by a picture pasted on a cell, which is entered without the editor
        (cell?.f && cell.f !== raw.v) ||
        cell?.p?.drawingsOrder?.length
      )
        return next(cell)
      // the nulls clear what Ctrl+Enter fills
      return { ...raw, p: raw.p ?? null, f: null, si: null }
    },
  })
  return { dispose: () => void dispose() }
}
