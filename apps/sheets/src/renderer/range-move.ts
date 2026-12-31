// SPDX-License-Identifier: Apache-2.0
// Cells that moved by themselves: what the journal, the links and the charts make of it, so that
// the screen agrees with what the save does in the file (docs/spec/editors/spreadsheet.md, Moved
// references).
import type { CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { moveFormula, type Area, type Move } from '@gladoffice/xlsx-gateway/glad/move-references'
import type { CellMoveOp } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import {
  moveEntries,
  recordMovedCells,
  type MovedEntries,
  type SheetNames,
} from './edit-journal-moves'
import type { CellsMovedParams } from './formula-moves'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { editChartRefs } from './workbook-ops'

export const sheetNamesOf = (runtime: UniverRuntime): SheetNames =>
  new Map(
    (runtime.univerAPI.getActiveWorkbook()?.getSheets() ?? []).map((sheet) => [
      sheet.getSheetId(),
      sheet.getSheetName(),
    ]),
  )

/** the chart references as they were and as a move left them, for its Undo */
const chartRefs = new WeakMap<CellMoveOp, Map<string, { had: string; left: string }>>()
const deletedSheets = new WeakMap<Move, MovedEntries>()

function moveChartRefs(state: LazyWorkbookState, op: CellMoveOp, move: Move, undo: boolean): void {
  const past = undo ? chartRefs.get(op) : undefined
  const refs = new Map<string, { had: string; left: string }>()
  editChartRefs(state, (ref, key) => {
    const was = past?.get(key)
    // a chart's reference always names its sheet
    const left = was?.left === ref ? was.had : moveFormula(ref, '', move)
    refs.set(key, { had: ref, left })
    return left
  })
  if (!undo) chartRefs.set(op, refs)
}

/** The cells whose content is another one since `op`, by sheet. */
function touched(sheetId: string, op: CellMoveOp): [string, Area][] {
  if (op.kind === 'move-range')
    return [
      [sheetId, op.from],
      [op.toSheet ?? sheetId, op.to],
    ]
  if (op.kind === 'sort-rows') return [[sheetId, op.area]]
  if (op.kind === 'copy-rules') return []
  if (op.kind === 'grow') {
    // the rows before too: after an Undo a chart reads those alone again
    return [[sheetId, { ...op.area, endRow: op.area.endRow + op.rows[0]! }]]
  }
  const end = op.axis === 'row' ? { endRow: Infinity } : { endColumn: Infinity }
  return [[sheetId, { ...op.area, ...end }]]
}

/** Records the move of a mark and returns the cells it changed, by sheet. */
export function recordCellsMoved(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  { subUnitId, op, undo = false }: CellsMovedParams,
): [string, CellBounds][] {
  const journal = state.editJournal
  const names = sheetNamesOf(runtime)
  if (!op) return []
  if (op.kind === 'remove-sheet') {
    const entries = undo
      ? moveEntries(journal, names, undefined, deletedSheets.get(op))
      : moveEntries(journal, names, op)
    if (!undo) deletedSheets.set(op, entries)
    return []
  }
  moveChartRefs(state, op, recordMovedCells(journal, names, subUnitId, op, undo), undo)
  return touched(subUnitId, op).flatMap(([sheetId, area]): [string, CellBounds][] => {
    const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)?.getSheet()
    if (!sheet) return []
    const bounds = {
      ...area,
      endRow: Math.min(area.endRow, sheet.getRowCount() - 1),
      endColumn: Math.min(area.endColumn, sheet.getColumnCount() - 1),
    }
    return [[sheetId, bounds]]
  })
}
