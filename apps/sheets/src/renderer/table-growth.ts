// SPDX-License-Identifier: Apache-2.0
import {
  generateRandomId,
  ICommandService,
  Rectangle,
  type IRange,
  type ICellData,
} from '@univerjs/core'
import { SetRangeValuesMutation, SetRangeValuesUndoMutationFactory } from '@univerjs/sheets'
import {
  TableManager,
  SetSheetTableMutation,
  TableColumnDataTypeEnum,
} from '@univerjs/preset-sheets-table'
import { takeColumnName } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { moveFormula } from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { lazyRangeEditable } from './univer-sync/lazy-window'
import { lastOperation } from './edit-journal-moves'
import { parseFormulaReferences } from './formula-closure'
import { qualifierMatches } from '@gladoffice/xlsx-gateway/glad/sheet-references'
import { expandTables, tablesOn } from './table-references'
import { pivotAreas } from './sheet-pivots'
import { excelCellHasValue } from './excel-jump-nav'
import { updateTableAdd } from './edit-journal'
import { pushVisualUndo } from './univer-sync/visuals'
import { filterModelOf } from './univer-sync/grid-filters'
import { RESTRIPE } from './table-stripes'
import type { RuleStep } from './moved-file-state'
import type { ruleMutations } from './line-moves'
import { calculatedCells } from './calculated-columns'
import { dataOf, referenceGrowth } from './reference-growth'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

export function tableColumn(displayName: string) {
  return {
    id: generateRandomId(),
    displayName,
    dataType: TableColumnDataTypeEnum.String,
    formula: '',
    meta: {},
    style: {},
  }
}

// Check the whole strip before the write, then grow only after the grid has recorded its Undo.
export function edgeGrowth(
  runtime: UniverRuntime,
  state: LazyWorkbookState | null,
  rulesFor: typeof ruleMutations,
  sheetId: string,
  entry: IRange,
) {
  if (!state) return
  const tables = tablesOn(state, sheetId)
  for (const { name, area, totals, isNew, headers } of tables) {
    if (!area) continue
    const { startRow, endRow, startColumn, endColumn } = area
    const down =
      !totals &&
      entry.startRow === endRow + 1 &&
      entry.startColumn >= startColumn &&
      entry.startColumn <= endColumn
    const right =
      entry.startColumn === endColumn + 1 && entry.startRow >= startRow && entry.startRow <= endRow
    if (!down && !right) continue
    const strip = down
      ? { ...area, startRow: endRow + 1, endRow: entry.endRow }
      : { ...area, startColumn: endColumn + 1, endColumn: entry.endColumn }
    const next = { ...area, endRow: strip.endRow, endColumn: strip.endColumn }
    if (
      !lazyRangeEditable(state, sheetId, strip) ||
      tables.some((t) => t.area && Rectangle.intersects(strip, t.area)) ||
      pivotAreas(state, sheetId).some((p) => Rectangle.intersects(strip, p))
    )
      return
    const book = runtime.univerAPI.getActiveWorkbook()!
    const sheet = book.getSheetBySheetId(sheetId)!.getSheet()
    const occupied = () => {
      for (let r = strip.startRow; r <= strip.endRow; r++)
        for (let c = strip.startColumn; c <= strip.endColumn; c++)
          if (excelCellHasValue(sheet.getCellRaw(r, c))) return true
      return false
    }
    const merged = () => sheet.getMergeData().some((m) => Rectangle.intersects(strip, m))
    if (occupied() || merged()) return
    return () => {
      if (!occupied() || merged()) return
      const formula = down && sheet.getCellRaw(entry.startRow, entry.startColumn)?.f
      if (
        formula &&
        parseFormulaReferences(expandTables(formula).toUpperCase()).some(
          ({ qualifier, token }) =>
            (!qualifier || qualifierMatches(qualifier, sheet.getName())) &&
            (token.startRow ?? 0) <= endRow &&
            (token.endRow ?? Infinity) >= startRow &&
            (token.startColumn ?? 0) <= endColumn &&
            (token.endColumn ?? Infinity) >= startColumn,
        )
      )
        return
      const injector = runtime.univer.__getInjector()
      const commands = injector.get(ICommandService)
      const unitId = book.getId()
      const at = { unitId, subUnitId: sheetId }
      const live = injector
        .get(TableManager)
        .getTablesBySubunitId(unitId, sheetId)
        .find((t) => Rectangle.equals(t.getRange(), area))
      const appendRows = next.endRow - endRow
      const appendColumns: string[] = []
      const cellValue: Record<number, Record<number, ICellData>> = {}
      const steps: RuleStep[] = []
      if (down) {
        const move = { kind: 'append', name, at: endRow + 1, count: appendRows } as const
        const [fill] = calculatedCells(runtime, state, at, move, steps)
        if (fill) Object.assign(cellValue, fill.params.cellValue)
      } else {
        const taken = new Set<string>()
        for (let c = startColumn; c <= endColumn; c++)
          taken.add(String(sheet.getCellRaw(startRow, c)?.v).toLowerCase())
        for (let c = endColumn + 1; c <= next.endColumn; c++) {
          const text = headers ? String(sheet.getCellRaw(startRow, c)?.v ?? '').trim() : ''
          const title = takeColumnName(text, taken)
          appendColumns.push(title)
          if (headers && title !== text) (cellValue[startRow] ??= {})[c] = { v: title }
        }
      }
      const op = down
        ? ({ kind: 'grow', area: dataOf(area, headers), headers, rows: [appendRows] } as const)
        : undefined
      const grow = op && referenceGrowth(runtime, state, rulesFor, sheetId, op, steps)
      const move = op && moveOf(op, sheet.getName())!
      if (move)
        for (const row of Object.values(cellValue))
          for (const cell of Object.values(row))
            if (cell.f) cell.f = moveFormula(cell.f, sheet.getName(), move)
      const write = { ...at, cellValue }
      const restore = injector.invoke(SetRangeValuesUndoMutationFactory, write)
      const journal = state.editJournal
      const original = journal.tableAdds.find((t) => t.name === name)
      const rowColType = down ? 'row' : 'column'
      const index = down ? endRow + 1 : endColumn + 1
      const count = appendRows || appendColumns.length
      const columnsJson = appendColumns.map(tableColumn)
      const paint = (undo: boolean) =>
        commands.syncExecuteCommand(RESTRIPE, { ...at, move: { kind: 'edge', area: strip, undo } })
      const apply = (undo: boolean) => {
        if (undo) grow?.(true)
        if (undo && !isNew) paint(true)
        const range = undo ? area : next
        if (original)
          updateTableAdd(journal, sheetId, name, {
            area: range,
            columnNames: undo ? original.columnNames : [...original.columnNames, ...appendColumns],
          })
        else if (undo) {
          const steps = journal.tableGrowth.get(sheetId)!
          steps.pop()
          if (!steps.length) journal.tableGrowth.delete(sheetId)
        } else {
          const steps = journal.tableGrowth.get(sheetId) ?? []
          steps.push({
            name,
            after: lastOperation(),
            rows: appendRows,
            columns: appendColumns.length,
          })
          journal.tableGrowth.set(sheetId, steps)
        }
        if (live) {
          const operationType = undo ? 'delete' : 'insert'
          const rowColOperation = { operationType, rowColType, index, count, columnsJson }
          commands.syncExecuteCommand(SetSheetTableMutation.id, {
            ...at,
            tableId: live.getId(),
            config: { rowColOperation },
          })
        }
        if (state.filterOrigins.get(sheetId)?.table === name)
          filterModelOf(runtime, sheetId)?.setRange({ ...range, endRow: range.endRow - totals })
        if (Object.keys(cellValue).length)
          commands.syncExecuteCommand(SetRangeValuesMutation.id, undo ? restore : write)
        if (!undo) grow?.(false)
        if (!undo && !isNew) paint(false)
      }
      apply(false)
      pushVisualUndo(runtime, { undo: () => apply(true), redo: () => apply(false) })
    }
  }
}
