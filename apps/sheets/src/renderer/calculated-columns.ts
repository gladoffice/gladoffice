// SPDX-License-Identifier: Apache-2.0
// Rows inserted into a table get the formulas of its calculated columns
// (docs/spec/editors/spreadsheet.md, Tables and their lines).
import type { ICellData } from '@univerjs/core'
import { SetRangeValuesMutation } from '@univerjs/sheets'
import {
  copiedRule,
  moveFormula,
  offsetFormula,
  type Move,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { calculatedColumns } from '@gladoffice/xlsx-gateway/glad/calculated-columns'
import type { RuleStep } from './moved-file-state'
import { calculatedSource, tableRowCopies } from '@gladoffice/sheets-core/table-edits'
import { indexedFormulaText } from './formula-view'
import { excelCellHasValue } from './excel-jump-nav'
import { tablesOn } from './table-references'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

export function sessionColumns(
  state: LazyWorkbookState | null,
  sheetId: string,
  move: Move | undefined,
) {
  if (move?.kind !== 'insert' || move.axis !== 'row') return []
  return (state?.editJournal.tableAdds ?? [])
    .filter((t) => t.sheetId === sheetId && t.area.startRow < move.at && move.at <= t.area.endRow)
    .map((t) => ({ name: t.name, scan: calculatedColumns(t.area) }))
}

export function calculatedCells(
  runtime: UniverRuntime,
  state: LazyWorkbookState | null,
  { unitId, subUnitId }: { readonly unitId: string; readonly subUnitId: string },
  move: Move | { kind: 'append'; name: string; at: number; count: number } | undefined,
  steps: RuleStep[],
  session: ReturnType<typeof sessionColumns> = [],
) {
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(subUnitId)
  if (!state || !sheet || !move) return []
  const append = move.kind === 'append'
  if (!append && (move.kind !== 'insert' || move.axis !== 'row')) return []
  const { at, count } = move
  const formulaAt = (row: number, column: number) =>
    sheet.getRange(row, column).getFormula() || indexedFormulaText(state, subUnitId, row, column)
  const cellValue: Record<number, Record<number, ICellData>> = {}
  for (const { name, area, headers, totals, calculated, isNew } of tablesOn(state, subUnitId)) {
    if (!area || (append ? name !== move.name : at <= area.startRow || at > area.endRow)) continue
    if (append && isNew) {
      const scan = calculatedColumns(area)
      for (let r = area.startRow + 1; r <= area.endRow; r++)
        for (let c = area.startColumn; c <= area.endColumn; c++) {
          const f = formulaAt(r, c)
          if (f) scan.add(r, c, f)
        }
      session.push({ name, scan })
    }
    const table = { ...area, headerRows: headers, totalsRows: totals }
    const sourceRow = Math.max(at - 1, area.startRow + headers)
    const styles = runtime.univerAPI.getActiveWorkbook()!.getWorkbook().getStyles()
    for (const copy of tableRowCopies(area, sourceRow, at, count)) {
      steps.push((rule) => copiedRule(rule, copy, true))
      const row = copy.to.startRow
      for (let c = area.startColumn; c <= area.endColumn; c++) {
        const style = styles.getStyleByCell(sheet.getSheet().getCellRaw(sourceRow, c))
        if (style) (cellValue[row] ??= {})[c] = { s: style }
      }
    }
    const columns =
      session
        .find((t) => t.name === name)
        ?.scan.formulas()
        .keys() ?? calculated
    for (const column of columns) {
      const source = calculatedSource(table, at, (row) => !!formulaAt(row, column))
      if (source === undefined) continue
      const original = formulaAt(source, column)!
      const formula = append ? original : moveFormula(original, move.sheet, move)
      const from = source < at ? source : source + count
      for (let row = at; row < at + count; row += 1)
        if (!append || !excelCellHasValue(sheet.getSheet().getCellRaw(row, column)))
          (cellValue[row] ??= {})[column] = {
            ...cellValue[row]?.[column],
            f: offsetFormula(formula, row - from, 0),
          }
    }
  }
  if (Object.keys(cellValue).length === 0) return []
  return [{ id: SetRangeValuesMutation.id, params: { unitId, subUnitId, cellValue } }]
}
