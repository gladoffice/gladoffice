// SPDX-License-Identifier: Apache-2.0
// Deletes a PivotTable (docs/spec/sheets-agent.md, deletePivot): the op of the assistant, and Delete
// over a whole one in the grid.
import { type IRange, Rectangle } from '@univerjs/core'
import { parseAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { pivotCells } from '@gladoffice/xlsx-gateway/glad/pivot-place'
import { CLEAR_COMMAND_PATTERN } from './app-constants'
import { mapSeriesRefs } from './edit-journal-structure'
import { findPivotAt, panelsAfterPivotEdit, type PivotActionContext } from './pivot-actions'
import { chartStep, filePivotSource } from './pivot-chart-replot'
import {
  newPivotIndex,
  pivotDefinition,
  type SheetPivot,
  sheetPivots,
  shownDefinition,
} from './sheet-pivots'
import { inOneStep } from './undo-batch'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/** The PivotTable a delete_pivot op names, or why it cannot be deleted. */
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
  if (!pivot)
    return {
      error: `delete_pivot: no PivotTable ${op.cell ?? `"${op.name}"`} on this sheet; read_sheet_features lists them.`,
    }
  const definition = pivotDefinition(state, pivot.path)
  if (!definition)
    return {
      error:
        'delete_pivot: the pivot definition is still loading or could not be read — retry shortly.',
    }
  if (definition.timeline)
    return {
      error: `delete_pivot: PivotTable "${definition.name}" has a timeline; delete the timeline in Excel first.`,
    }
  return pivot
}

/** The PivotTables of which a command clears every cell. `held`: one cannot be deleted, because it
 *  has a timeline, which no save takes out, or because its definition is not read. */
export function pivotsCleared(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  { id, params }: { id: string; params?: unknown },
): { sheetId: string; pivots: SheetPivot[]; held: boolean } {
  const at = params as { subUnitId?: string; ranges?: IRange[] } | undefined
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
  const sheetId = at?.subUnitId ?? sheet?.getSheetId() ?? ''
  if (!CLEAR_COMMAND_PATTERN.test(id)) return { sheetId, pivots: [], held: false }
  const selected = sheet?.getSelection()?.getActiveRangeList() ?? []
  const ranges = at?.ranges ?? selected.map((one) => one.getRange())
  const pivots = sheetPivots(state, sheetId).filter(({ outputRef }) =>
    ranges.some((range) => Rectangle.contains(range, parseRange(outputRef))),
  )
  const held = pivots.some(({ path }) => {
    const definition = pivotDefinition(state, path)
    return !definition || definition.timeline
  })
  return { sheetId, pivots, held }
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
      const { pageFields, pageGrid } = shownDefinition(state, pivot.path)!
      const cells = pivotCells(parseRange(pivot.outputRef), pageGrid ?? [pageFields.length, 1])
      takeOut(ctx, state, sheetId, pivot)
      // once it is out: the grid does not clear a part of a PivotTable
      for (const { startRow, startColumn, endRow, endColumn } of cells)
        sheet
          .getRange(startRow, startColumn, endRow - startRow + 1, endColumn - startColumn + 1)
          .clearContent()
    }
    also()
  })
}

/** Series with the values they show, and no cells. */
const literal = mapSeriesRefs('', () => undefined)

function takeOut(
  ctx: PivotActionContext,
  state: LazyWorkbookState,
  sheetId: string,
  { path, name }: SheetPivot,
): void {
  const { pivotAdds, pivotRemovals, pivotRefreshUpdates, visualAdds, chartEdits } =
    state.editJournal
  const added = newPivotIndex(state, path)
  if (added >= 0) pivotAdds.splice(added, 1)
  else {
    pivotRemovals.add(path)
    pivotRefreshUpdates.delete(path)
  }
  panelsAfterPivotEdit(ctx, path)
  if (!name) return
  // as in Excel its charts keep their values, and the next PivotTable of this name is not theirs
  const source = filePivotSource(state, sheetId, name)
  for (const visuals of [visualAdds, state.file.visuals])
    for (const before of [...visuals]) {
      const { id, chart, chartPath = '' } = before
      if (!chart) continue
      if (visuals === visualAdds) {
        if (before.sheetId !== sheetId || chart.pivotTable !== name) continue
      } else if (chart.pivotSource?.toLowerCase() !== source) continue
      const { pivotTable: _table, pivotSource: _source, ...rest } = chart
      const after = { ...before, chart: { ...rest, series: rest.series.map(literal) } }
      const edit = chartEdits.get(chartPath)
      chartStep(ctx, (was) => {
        const at = visuals.findIndex((one) => one.id === id)
        if (at >= 0) visuals[at] = was ? before : after
        if (!edit) return
        const { series, seriesSet } = edit
        chartEdits.set(chartPath, {
          ...edit,
          ...(!was && series && { series: series.map(literal) }),
          ...(!was && seriesSet && { seriesSet: seriesSet.map(literal) }),
        })
      })
    }
}
