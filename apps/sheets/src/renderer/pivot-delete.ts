// SPDX-License-Identifier: Apache-2.0
// Deletes a PivotTable (docs/spec/sheets-agent.md, deletePivot): the op of the assistant, and Delete
// over a whole one in the grid.
import { type IRange, Rectangle } from '@univerjs/core'
import { parseAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { pivotTaken } from '@gladoffice/xlsx-gateway/glad/pivot-place'
import { CLEAR_COMMAND_PATTERN } from './app-constants'
import { findPivotAt, panelsAfterPivotEdit, type PivotActionContext } from './pivot-actions'
import { newPivotIndex, pivotDefinition, type SheetPivot, sheetPivots } from './sheet-pivots'
import { inOneStep } from './undo-batch'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { pushVisualUndo } from './univer-sync'

/** The PivotTable a delete_pivot op names, or why there is none. */
export function pivotToDelete(
  state: LazyWorkbookState,
  op: { sheetId: string; cell?: string | undefined; name?: string | undefined },
): SheetPivot | { error: string } {
  const { row, column } = parseAddress(op.cell ?? 'A1')
  const area = { startRow: row, endRow: row, startColumn: column, endColumn: column }
  const pivot =
    op.name === undefined
      ? findPivotAt(state, op.sheetId, area)?.pivot
      : sheetPivots(state, op.sheetId).find(
          ({ name }) => name?.toLowerCase() === op.name!.toLowerCase(),
        )
  // the save finds it by its name, which its definition has
  if (pivot?.name) return pivot
  return {
    error: pivot
      ? 'delete_pivot: the pivot definition is still loading or could not be read — retry shortly.'
      : `delete_pivot: no PivotTable ${op.cell ?? `"${op.name}"`} on this sheet; read_sheet_features lists them.`,
  }
}

/** The PivotTables of which a command clears every cell. */
export function pivotsCleared(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  { id, params }: { id: string; params?: unknown },
): { sheetId: string; pivots: SheetPivot[] } {
  const at = params as { subUnitId?: string; ranges?: IRange[] } | undefined
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
  const sheetId = at?.subUnitId ?? sheet?.getSheetId() ?? ''
  if (!CLEAR_COMMAND_PATTERN.test(id)) return { sheetId, pivots: [] }
  const selected = sheet?.getSelection()?.getActiveRangeList() ?? []
  const ranges = at?.ranges ?? selected.map((one) => one.getRange())
  const pivots = sheetPivots(state, sheetId).filter(
    ({ name, outputRef }) =>
      name && ranges.some((range) => Rectangle.contains(range, parseRange(outputRef))),
  )
  return { sheetId, pivots }
}

/** Deletes PivotTables with their cells, and runs `also`, as one undo step. */
export function deletePivots(
  ctx: PivotActionContext,
  sheetId: string,
  pivots: readonly SheetPivot[],
  also = () => {},
): void {
  const [runtime, state] = [ctx.univerRef.current!, ctx.lazyWorkbookRef.current!]
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId(sheetId)!
  inOneStep(runtime, state, () => {
    for (const pivot of pivots) {
      const filters = pivotDefinition(state, pivot.path)?.pageFields.length ?? 0
      const block = pivotTaken(parseRange(pivot.outputRef), filters)
      takeOut(ctx, state, sheetId, pivot)
      // once it is out: the grid does not clear a part of a PivotTable
      const { startRow, startColumn, endRow, endColumn } = block
      sheet
        .getRange(startRow, startColumn, endRow - startRow + 1, endColumn - startColumn + 1)
        .clearContent()
    }
    also()
  })
}

function takeOut(
  ctx: PivotActionContext,
  state: LazyWorkbookState,
  sheetId: string,
  { path, name }: SheetPivot,
): void {
  const { pivotAdds, pivotRemovals, pivotRefreshUpdates, visualAdds } = state.editJournal
  const added = newPivotIndex(state, path)
  if (added >= 0) pivotAdds.splice(added, 1)
  else {
    pivotRemovals.add(path)
    pivotRefreshUpdates.delete(path)
  }
  panelsAfterPivotEdit(ctx, path)
  // the next PivotTable of this name is not theirs
  for (const { id, chart } of visualAdds.filter((one) => one.sheetId === sheetId)) {
    if (!chart || chart.pivotTable !== name) continue
    const bind = (pivotTable: string | undefined) => () => {
      const at = visualAdds.findIndex((one) => one.id === id)
      const now = visualAdds[at]
      if (now?.chart) visualAdds[at] = { ...now, chart: { ...now.chart, pivotTable } }
    }
    bind(undefined)()
    pushVisualUndo(ctx.univerRef.current!, { undo: bind(name), redo: bind(undefined) })
  }
}
