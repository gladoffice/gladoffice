// SPDX-License-Identifier: Apache-2.0
// Closing the cell editor without a change never changes the cell (docs/spec/editors/
// spreadsheet.md, Cell writes). Univer reads the editor's text again on every close, so F2 and
// Enter on the text "007" made it the number 7. The text alone cannot tell: "100" typed over the
// text "100" is meant to become a number. Entering a held formula again (held-cells.ts) asks anew
// whether the engine computes it.
import { CellValueType } from '@univerjs/core'
import { AFTER_CELL_EDIT, SheetInterceptorService } from '@univerjs/sheets'
import { IEditorBridgeService } from '@univerjs/sheets-ui'

import { isOrdinaryFormula } from './file-cells'
import { indexedFormulaText } from './formula-view'
import { isHeld, withoutHold } from './held-cells'
import { engineLacksFormula } from './univer-sync'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

export function installUntouchedEdit(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null } = { current: null },
): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const { writeCellInterceptor } = injector.get(SheetInterceptorService)
  const dispose = writeCellInterceptor.intercept(AFTER_CELL_EDIT, {
    // before the Region (10) and the number formats read the text
    priority: 20,
    handler: (cell, { subUnitId, worksheet, row, col }, next) => {
      const raw = worksheet.getCellRaw(row, col)
      const isStillHeld = () => {
        const state = stateRef.current
        const at = [subUnitId, row, col] as const
        if (!state || !isHeld(raw) || cell?.f !== indexedFormulaText(state, ...at)) return false
        return engineLacksFormula(cell!.f!) || !isOrdinaryFormula(state, ...at)
      }
      if (
        !raw ||
        raw.f ||
        raw.si ||
        injector.get(IEditorBridgeService).getEditorDirty() ||
        // the flag is reset by a double click on a cell while a formula is typed, and is not set
        // by a picture pasted on a cell, which is entered without the editor
        (cell?.f && cell.f !== raw.v && !isStillHeld()) ||
        cell?.p?.drawingsOrder?.length
      ) {
        // An erased value would inherit FORCE_STRING from the previous text.
        if (cell?.v === '' && !cell.p && cell.t !== CellValueType.FORCE_STRING) cell.v = null
        // the editor starts from the cell as it is, its mark included
        return next(cell && isHeld(cell) ? { ...cell, custom: withoutHold(cell) } : cell)
      }
      // the nulls clear what Ctrl+Enter fills
      return { ...raw, p: raw.p ?? null, f: null, si: null }
    },
  })
  return { dispose: () => void dispose() }
}
