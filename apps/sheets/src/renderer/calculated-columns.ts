// SPDX-License-Identifier: Apache-2.0
// Rows inserted into a table of the file get the formulas of its calculated columns
// (docs/spec/editors/spreadsheet.md, Tables and their lines).
import type { ICellData, IMutationInfo } from '@univerjs/core'
import { SetRangeValuesMutation } from '@univerjs/sheets'
import {
  moveFormula,
  offsetFormula,
  type Move,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { calculatedSource } from '@gladoffice/sheets-core/table-edits'
import { indexedFormulaText } from './formula-view'
import { tablesOn } from './table-references'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/** Asked for before the rows are there; Undo takes the cells away with their rows. */
export function calculatedCells(
  runtime: UniverRuntime,
  state: LazyWorkbookState | null,
  { unitId, subUnitId }: { readonly unitId: string; readonly subUnitId: string },
  move: Move | undefined,
): IMutationInfo[] {
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(subUnitId)
  if (!state || !sheet || move?.kind !== 'insert' || move.axis !== 'row') return []
  const { at, count } = move
  const formulaAt = (row: number, column: number) =>
    sheet.getRange(row, column).getFormula() || indexedFormulaText(state, subUnitId, row, column)
  const cellValue: Record<number, Record<number, ICellData>> = {}
  for (const { area, headers, totals, calculated } of tablesOn(state, subUnitId)) {
    if (!area || at <= area.startRow || at > area.endRow) continue
    const table = { ...area, headerRows: headers, totalsRows: totals }
    for (const column of calculated) {
      const source = calculatedSource(table, at, (row) => !!formulaAt(row, column))
      if (source === undefined) continue
      const formula = moveFormula(formulaAt(source, column)!, move.sheet, move)
      const from = source < at ? source : source + count
      for (let row = at; row < at + count; row += 1)
        (cellValue[row] ??= {})[column] = { f: offsetFormula(formula, row - from, 0) }
    }
  }
  if (Object.keys(cellValue).length === 0) return []
  return [{ id: SetRangeValuesMutation.id, params: { unitId, subUnitId, cellValue } }]
}
