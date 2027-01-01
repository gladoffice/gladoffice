// SPDX-License-Identifier: Apache-2.0
// Formulas entered into a workbook of which the grid has a part, that read cells it does not have:
// the rest is loaded for them (docs/spec/editors/spreadsheet.md, A formula entered in a large
// workbook).
import { ErrorType, ErrorValueObject, IFormulaRuntimeService } from '@univerjs/engine-formula'
import {
  sharedCells,
  withoutReferenceOperators,
} from '@gladoffice/xlsx-gateway/glad/reference-operators'
import { sameSheetName, scanSheetRanges } from '@gladoffice/xlsx-gateway/glad/sheet-references'
import { isTooLargeToLoad } from './after-full-load'
import { lazySheetScreenExtent } from './file-cells'
import { containsUnresolvedNames, parseReferenceToken } from './formula-closure'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/** Whether the formula reads a cell of the file that the grid does not have, or may. */
export function readsPastGrid(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  own: string,
  formula: string,
): boolean {
  if (/\b(?:INDIRECT|OFFSET)\s*\(/i.test(formula) || containsUnresolvedNames(formula)) return true
  const sheets = runtime.univerAPI.getActiveWorkbook()?.getSheets() ?? []
  const home = sheets.find((sheet) => sheet.getSheetId() === own)?.getSheetName()
  const read = withoutReferenceOperators(formula, (left, right) =>
    sharedCells(left, right, { home }),
  )
  return scanSheetRanges(read).some(({ first, second }) => {
    const { qualifier } = first
    const sheetId = qualifier
      ? sheets.find((sheet) => sameSheetName(sheet.getSheetName(), qualifier.first))?.getSheetId()
      : own
    const address = second ? `${first.address}:${second.address}` : first.address
    const token = parseReferenceToken(address.toUpperCase())
    if (sheetId === undefined || qualifier?.last !== undefined || !token) return true
    const extent = lazySheetScreenExtent(state, sheetId)
    if (!extent) return false
    const startRow = token.startRow ?? 0
    const endRow = Math.min(token.endRow ?? Infinity, extent.rows - 1)
    const startColumn = token.startColumn ?? 0
    const endColumn = Math.min(token.endColumn ?? Infinity, extent.columns - 1)
    if (startRow > endRow || startColumn > endColumn) return false
    const loaded = state.loadedRanges.get(sheetId)
    return !(
      loaded &&
      loaded.startRow <= startRow &&
      loaded.endRow >= endRow &&
      loaded.startColumn <= startColumn &&
      loaded.endColumn >= endColumn
    )
  })
}

/** Such a formula shows `#GETTING_DATA` while `load` brings the workbook in, and #N/A where it
 *  cannot; `preloadEntireWorkbook` has it calculated after. */
export function installPastGrid(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
  load: () => void,
  tooLarge: () => void,
): void {
  const service = runtime.univer.__getInjector().get(IFormulaRuntimeService)
  const { setRuntimeData } = service
  service.setRuntimeData = function (result) {
    const state = stateRef.current
    const { currentSubUnitId: sheetId, currentRow, currentColumn } = service
    // the file's own formulas have what they read (formula-closure.ts), or their stored results
    const formula =
      state && !state.formulaMode && !state.flags.preloadComplete
        ? state.editJournal.cells.get(sheetId)?.get(`${currentRow}:${currentColumn}`)?.formula
        : undefined
    if (!state || !formula || !readsPastGrid(runtime, state, sheetId, formula))
      return setRuntimeData.call(this, result)
    const { flags } = state
    const isLarge = isTooLargeToLoad(state)
    if (!flags.preloadRunning && (isLarge || flags.pastGrid === 'none')) {
      flags.pastGrid = 'none'
      if (isLarge) tooLarge()
      return setRuntimeData.call(this, ErrorValueObject.create(ErrorType.NA))
    }
    flags.pastGrid = 'loading'
    if (!flags.preloadRunning) load()
    setRuntimeData.call(this, ErrorValueObject.create(ErrorType.CONNECT))
  }
}
