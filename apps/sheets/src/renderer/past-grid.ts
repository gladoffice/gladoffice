// SPDX-License-Identifier: Apache-2.0
// Formulas typed into a workbook of which the grid has a part, that read cells it does not have:
// the workbook engine calculates them, and Univer takes its result for its own, so that what
// depends on them is right too (docs/spec/editors/spreadsheet.md, An edit's results).
import type { IRange } from '@univerjs/core'
import {
  ErrorType,
  ErrorValueObject,
  FormulaDataModel,
  IFormulaRuntimeService,
  NumberValueObject,
  StringValueObject,
  type BaseValueObject,
} from '@univerjs/engine-formula'
import { qualifierMatches } from '@gladoffice/xlsx-gateway/glad/sheet-references'
import { lazySheetScreenExtent } from './file-cells'
import { containsUnresolvedNames, parseFormulaReferences } from './formula-closure'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

export interface PastFormula {
  readonly sheetId: string
  readonly row: number
  readonly column: number
  readonly formula: string
  /** undefined until the engine has answered, null when it cannot */
  value?: string | number | null
  isError?: boolean
}

const formulas = new WeakMap<LazyWorkbookState, Map<string, PastFormula>>()

/** The formulas the engine was asked for so far, by cell. */
export function pastFormulas(state: LazyWorkbookState): Map<string, PastFormula> {
  let found = formulas.get(state)
  if (!found) formulas.set(state, (found = new Map()))
  return found
}

function hasCells(state: LazyWorkbookState, sheetId: string, range: IRange): boolean {
  const loaded = state.loadedRanges.get(sheetId)
  if (
    loaded &&
    loaded.startRow <= range.startRow &&
    loaded.endRow >= range.endRow &&
    loaded.startColumn <= range.startColumn &&
    loaded.endColumn >= range.endColumn
  )
    return true
  const pinned = state.closure.pinned.get(sheetId)
  const size = (range.endRow - range.startRow + 1) * (range.endColumn - range.startColumn + 1)
  if (!pinned || pinned.size < size) return false
  for (let row = range.startRow; row <= range.endRow; row += 1)
    for (let column = range.startColumn; column <= range.endColumn; column += 1)
      if (!pinned.has(`${row}:${column}`)) return false
  return true
}

/** Whether the formula reads a cell of the file that the grid does not have, or may. */
function readsPastGrid(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  formula: string,
): boolean {
  if (/\b(?:INDIRECT|OFFSET)\s*\(/i.test(formula) || containsUnresolvedNames(formula)) return true
  const sheets = runtime.univerAPI.getActiveWorkbook()?.getSheets() ?? []
  return parseFormulaReferences(formula).some(({ qualifier, token }) => {
    const target =
      qualifier === undefined
        ? sheetId
        : sheets.find((sheet) => qualifierMatches(qualifier, sheet.getSheetName()))?.getSheetId()
    if (target === undefined) return true
    const extent = lazySheetScreenExtent(state, target)
    if (!extent) return false
    const range = {
      startRow: token.startRow ?? 0,
      endRow: Math.min(token.endRow ?? Infinity, extent.rows - 1),
      startColumn: token.startColumn ?? 0,
      endColumn: Math.min(token.endColumn ?? Infinity, extent.columns - 1),
    }
    if (range.startRow > range.endRow || range.startColumn > range.endColumn) return false
    return !hasCells(state, target, range)
  })
}

/** Gives Univer the engine's result of each such formula: `#GETTING_DATA` until it is there, #N/A
 *  where it cannot be had. `ask` has the engine calculate. */
export function installPastGrid(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
  ask: () => void,
): void {
  const injector = runtime.univer.__getInjector()
  const service = injector.get(IFormulaRuntimeService)
  const model = injector.get(FormulaDataModel)
  const { setRuntimeData } = service

  function engineResult(): BaseValueObject | undefined {
    const state = stateRef.current
    if (!state || state.formulaMode || state.flags.preloadComplete) return undefined
    const { currentSubUnitId: sheetId, currentRow: row, currentColumn: column } = service
    const formula = model.getFormulaStringByCell(row, column, sheetId, service.currentUnitId)
    if (!formula || !readsPastGrid(runtime, state, sheetId, formula)) return undefined
    const asked = pastFormulas(state)
    const key = `${sheetId}:${row}:${column}`
    let known = asked.get(key)
    if (known?.formula !== formula) {
      asked.set(key, (known = { sheetId, row, column, formula }))
      ask()
    }
    const { value, isError } = known
    if (value === undefined) return ErrorValueObject.create(ErrorType.CONNECT)
    if (value === null) return ErrorValueObject.create(ErrorType.NA)
    if (isError) return ErrorValueObject.create(value as ErrorType)
    return typeof value === 'number'
      ? NumberValueObject.create(value)
      : StringValueObject.create(value)
  }

  service.setRuntimeData = function (result) {
    setRuntimeData.call(this, engineResult() ?? result)
  }
}
