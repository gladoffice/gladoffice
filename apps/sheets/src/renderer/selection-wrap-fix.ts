// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Selection edge-wrap guard. Univer's MoveSelectionCommand calls
 * findNextRange with its default isGoBack=true, so an arrow key at the
 * sheet edge wraps the selection to the opposite side and shifts one
 * row/column (Z1000 + Down lands on A1's path). Enter/Tab have an
 * upstream no-wrap guard; arrow keys don't — cancel the command when no
 * visible cell exists in the pressed direction. Ctrl+arrow (jumpOver)
 * never wraps upstream, so the same cancel is a no-op for it.
 */
import {
  Direction,
  ICommandService,
  IUniverInstanceService,
  UniverInstanceType,
  type Workbook,
} from '@univerjs/core'
import {
  RemoveColMutation,
  RemoveRowMutation,
  SetSelectionsOperation,
  SheetsSelectionsService,
} from '@univerjs/sheets'

import type { UniverRuntime } from './univer-state'

export const MOVE_SELECTION_COMMAND = 'sheet.command.move-selection'

export interface WorksheetGrid {
  getRowCount(): number
  getColumnCount(): number
  getRowVisible(row: number): boolean
  getColVisible(col: number): boolean
}

export interface SelectionRange {
  startRow: number
  startColumn: number
  endRow: number
  endColumn: number
}

export function moveWouldWrap(
  direction: Direction,
  range: SelectionRange,
  sheet: WorksheetGrid,
): boolean {
  switch (direction) {
    case Direction.UP:
      for (let row = range.startRow - 1; row >= 0; row -= 1) {
        if (sheet.getRowVisible(row)) return false
      }
      return true
    case Direction.DOWN:
      for (let row = range.endRow + 1; row < sheet.getRowCount(); row += 1) {
        if (sheet.getRowVisible(row)) return false
      }
      return true
    case Direction.LEFT:
      for (let col = range.startColumn - 1; col >= 0; col -= 1) {
        if (sheet.getColVisible(col)) return false
      }
      return true
    case Direction.RIGHT:
      for (let col = range.endColumn + 1; col < sheet.getColumnCount(); col += 1) {
        if (sheet.getColVisible(col)) return false
      }
      return true
    default:
      return false
  }
}

export function installSelectionWrapGuard(runtime: UniverRuntime): { dispose(): void } {
  return runtime.univerAPI.addEvent(runtime.univerAPI.Event.BeforeCommandExecute, (event) => {
    if (event.id !== MOVE_SELECTION_COMMAND) return
    const { direction } = (event.params ?? {}) as { direction?: Direction }
    if (direction === undefined) return
    const workbook = runtime.univerAPI.getActiveWorkbook()
    const range = workbook?.getActiveRange()?.getRange()
    const sheet = workbook?.getActiveSheet()?.getSheet()
    if (!range || !sheet) return
    if (moveWouldWrap(direction, range, sheet)) event.cancel = true
  })
}

/**
 * Brings a selection back into a sheet that lost rows or columns, as an Undo of an insertion
 * leaves it: `getActiveRange()` throws for a range past the edge, in the App's render too.
 */
export function installSelectionBounds(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  return commands.onCommandExecuted(({ id, params }) => {
    if (id !== RemoveRowMutation.id && id !== RemoveColMutation.id) return
    const { unitId, subUnitId } = params as { unitId: string; subUnitId: string }
    const sheet = injector
      .get(IUniverInstanceService)
      .getUnit<Workbook>(unitId, UniverInstanceType.UNIVER_SHEET)
      ?.getSheetBySheetId(subUnitId)
    if (!sheet) return
    const [row, column] = [sheet.getRowCount() - 1, sheet.getColumnCount() - 1]
    const inside = <T extends SelectionRange>(range: T): T => ({
      ...range,
      startRow: Math.min(range.startRow, row),
      endRow: Math.min(range.endRow, row),
      startColumn: Math.min(range.startColumn, column),
      endColumn: Math.min(range.endColumn, column),
    })
    const selections = injector
      .get(SheetsSelectionsService)
      .getWorkbookSelections(unitId)
      .getSelectionsOfWorksheet(subUnitId)
    if (selections.every(({ range }) => range.endRow <= row && range.endColumn <= column)) return
    commands.syncExecuteCommand(SetSelectionsOperation.id, {
      unitId,
      subUnitId,
      selections: selections.map(({ range, primary, ...rest }) => ({
        ...rest,
        range: inside(range),
        primary: primary && {
          ...inside(primary),
          actualRow: Math.min(primary.actualRow, row),
          actualColumn: Math.min(primary.actualColumn, column),
        },
      })),
    })
  })
}
