// SPDX-License-Identifier: Apache-2.0
// What Univer's formula engine gets from us, for the app and the tests alike.
import { isManualCalculation } from './calc-options'
import { installCellFilenameFunction } from './cell-function'
import { installCriteriaCompareCacheFix } from './criteria-compare-cache'
import { installSheetRangeReferences } from './formula-3d-reference'
import { installFormulaExcelFixes } from './formula-excel-fixes'
import { installExtraFunctions } from './formula-extra-functions'
import { installDateFunctions } from './formula-functions'
import { installFormulaGuard } from './formula-guard'
import { installFormulaLexerFix } from './formula-lexer-fix'
import { installFormulaResults } from './formula-null-result'
import { installFormulaParser } from './formula-parser'
import { indexedFormulaText } from './formula-view'
import { installIfsEmptySetFix } from './ifs-empty-set'
import { installRateFallback } from './rate-function'
import { installTableReferences } from './table-references'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/** To be installed after the hooks that hold a calculation back; returns what takes it out. */
export function installFormulaEngine(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
): () => void {
  const path = () => stateRef.current?.file.path ?? null
  const installed = [
    installFormulaParser(runtime),
    installCellFilenameFunction(runtime, path),
    // RATE converges near -100% via bisection instead of erroring.
    installRateFallback(runtime),
    installDateFunctions(runtime, () => stateRef.current?.file.date1904 === true),
    // 3D references (Sheet1:Sheet4!C1) read every sheet in the span.
    installSheetRangeReferences(runtime),
    // CEILING/FLOOR.MATH, AGGREGATE's COUNTA, FORMULATEXT of a kept cell, references past the grid.
    installFormulaExcelFixes(runtime, (sheetId, row, column) =>
      indexedFormulaText(stateRef.current, sheetId, row, column),
    ),
    // GETPIVOTDATA from the file's PivotTables, INFO's offline answers, REGEXTEST.
    installExtraFunctions(runtime, {
      path,
      pivots: (sheetId) => {
        const state = stateRef.current
        const sheet = state?.file.sheets.find((candidate) => candidate.id === sheetId)
        return (sheet?.pivotTables ?? []).flatMap((pivot) => {
          const definition = state?.pivotDefinitions.get(pivot.path)
          return definition ? [definition] : []
        })
      },
      manual: () => isManualCalculation(runtime),
    }),
    // MINIFS/MAXIFS over zero matching cells return 0, not blank.
    installIfsEmptySetFix(runtime),
    // Repeated *IF(S) '=' compares on text columns survive the inverted-
    // index cache when the criteria was number-coerced ("2026-06").
    installCriteriaCompareCacheFix(),
    // Escaped quotes ("") no longer shift lexer indices and silently
    // rewrite committed formulas.
    installFormulaLexerFix(runtime),
  ]
  installTableReferences(runtime, stateRef)
  installFormulaResults(runtime, stateRef)
  // last: it is around all the others
  installFormulaGuard(runtime, stateRef)
  return () => {
    for (const { dispose } of installed) dispose()
  }
}
