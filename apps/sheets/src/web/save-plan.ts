// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { StreamingEntrySource, BrowserMutationPlan } from './streaming-save'
import type { WorkbookSaveRequest } from '../shared/desktop-api'
import {
  planCellEditsToXlsx,
  type CellEdit,
  type SheetStructuralOps,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-core'
import type { SheetEditPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { setChartPartPatch } from '@gladoffice/xlsx-gateway/gateway/xlsx-chart'
import { chartAxesPatch } from '@gladoffice/sheets-core/chart-axes'

// Chart edits' major unit, secondary axes and trendlines (docs/spec/sheets-agent.md, Chart axes)
setChartPartPatch(chartAxesPatch)

export async function planWorkbookChanges(
  source: StreamingEntrySource,
  session: { sheetNames: Map<string, string> },
  request: WorkbookSaveRequest,
): Promise<BrowserMutationPlan> {
  // Sheet ops resolve first: added sheets have Univer ids the session map doesn't know.
  // The save renames first (phase 1), so every payload names a sheet by its final name.
  const addedSheetNames = new Map<string, string>()
  // Added sheet id → id of the file sheet whose part seeds the new part.
  const duplicateSources = new Map<string, string>()
  // File sheet id → its new name.
  const renamedTo = new Map<string, string>()
  const removals: string[] = []
  const hiddenChanges: { sheetId: string; hidden: boolean }[] = []
  let orderChanged = false
  for (const op of request.sheetOps) {
    if (op.kind === 'add-sheet') {
      addedSheetNames.set(op.sheetId, op.name)
      continue
    }
    if (op.kind === 'duplicate-sheet') {
      // The renderer resolves duplicate chains to a sheet the file knows,
      // so the source must be in the session map.
      if (!session.sheetNames.has(op.sourceSheetId)) {
        throw new Error(`Unknown duplicate source ${op.sourceSheetId}.`)
      }
      addedSheetNames.set(op.sheetId, op.name)
      duplicateSources.set(op.sheetId, op.sourceSheetId)
      continue
    }
    if (op.kind === 'reorder-sheets') {
      orderChanged = true
      continue
    }
    if (op.kind === 'set-sheet-hidden') {
      hiddenChanges.push({ sheetId: op.sheetId, hidden: op.hidden })
      continue
    }
    const fileName = session.sheetNames.get(op.sheetId)
    if (op.kind === 'rename-sheet' && addedSheetNames.has(op.sheetId)) {
      addedSheetNames.set(op.sheetId, op.newName)
      continue
    }
    if (!fileName) throw new Error(`Unknown worksheet ${op.sheetId}.`)
    if (op.kind === 'rename-sheet') renamedTo.set(op.sheetId, op.newName)
    else removals.push(fileName)
  }
  /// the sheet's final name: an added sheet's, a renamed one's new name, else its file name
  const resolveSheetName = (sheetId: string): string => {
    const sheetName =
      addedSheetNames.get(sheetId) ?? renamedTo.get(sheetId) ?? session.sheetNames.get(sheetId)
    if (!sheetName) throw new Error(`Unknown worksheet ${sheetId}.`)
    return sheetName
  }
  let sheetPlan: SheetEditPlan | undefined
  if (request.sheetOps.length > 0) {
    sheetPlan = {
      renames: [...renamedTo].map(([sheetId, newName]) => ({
        sheetName: session.sheetNames.get(sheetId)!,
        newName,
      })),
      additions: [...addedSheetNames].map(([sheetId, name]) => {
        const source = duplicateSources.get(sheetId)
        // a source this save deletes keeps its file name
        return {
          name,
          sourceSheetName: source === undefined ? undefined : resolveSheetName(source),
        }
      }),
      removals,
      hiddenChanges: hiddenChanges.map(({ sheetId, hidden }) => ({
        sheetName: resolveSheetName(sheetId),
        hidden,
      })),
      orderChanged,
      order: request.sheetOrder.map(resolveSheetName),
    }
  }

  const edits: CellEdit[] = request.edits.map((edit) => ({
    sheetName: resolveSheetName(edit.sheetId),
    row: edit.row,
    column: edit.column,
    writeValue: edit.writeValue,
    cell: { value: edit.value, formula: edit.formula },
    style: edit.style,
    rich: edit.rich,
    styleReset: edit.styleReset,
  }))
  const bulkConstantFills = (request.bulkConstantFills ?? []).map(({ sheetId, ...fill }) => ({
    sheetName: resolveSheetName(sheetId),
    ...fill,
  }))
  const opsBySheet = new Map<string, SheetStructuralOps['ops'][number][]>()
  for (const op of request.structuralOps) {
    const sheetName = resolveSheetName(op.sheetId)
    const sheetOps = opsBySheet.get(sheetName) ?? []
    if ('range' in op) {
      sheetOps.push({ kind: op.kind, range: op.range })
    } else if ('size' in op) {
      sheetOps.push({ kind: op.kind, start: op.start, end: op.end, size: op.size })
    } else if ('level' in op) {
      sheetOps.push({
        kind: op.kind,
        start: op.start,
        end: op.end,
        level: op.level,
        ...(op.collapsed === undefined ? {} : { collapsed: op.collapsed }),
      })
    } else if ('hidden' in op) {
      sheetOps.push({ kind: op.kind, start: op.start, end: op.end, hidden: op.hidden })
    } else if ('style' in op) {
      sheetOps.push({ kind: op.kind, start: op.start, end: op.end, style: op.style })
    } else if ('before' in op) {
      sheetOps.push({ kind: op.kind, index: op.index, count: op.count, before: op.before })
    } else {
      sheetOps.push({ kind: op.kind, index: op.index, count: op.count })
    }
    opsBySheet.set(sheetName, sheetOps)
  }
  const structuralOps: SheetStructuralOps[] = [...opsBySheet].map(([sheetName, ops]) => ({
    sheetName,
    ops,
  }))
  const filterStates = request.filterStates.map((state) => ({
    sheetName: resolveSheetName(state.sheetId),
    filter: state.filter,
    hiddenRows: state.hiddenRows,
    visibilityRange: state.visibilityRange,
  }))
  const linksBySheet = new Map<string, { row: number; column: number; target: string | null }[]>()
  for (const link of request.hyperlinkEdits) {
    const sheetName = resolveSheetName(link.sheetId)
    const sheetLinks = linksBySheet.get(sheetName) ?? []
    sheetLinks.push({ row: link.row, column: link.column, target: link.target })
    linksBySheet.set(sheetName, sheetLinks)
  }
  const hyperlinkEdits = [...linksBySheet].map(([sheetName, links]) => ({
    sheetName,
    edits: links,
  }))
  const cfStates = request.cfStates.map((state) => ({
    sheetName: resolveSheetName(state.sheetId),
    rules: state.rules,
  }))
  const dvStates = request.dvStates.map((state) => ({
    sheetName: resolveSheetName(state.sheetId),
    rules: state.rules,
  }))
  const sheetProtections = request.sheetProtections.map((state) => ({
    sheetName: resolveSheetName(state.sheetId),
    protected: state.protected,
  }))
  const protectedRangeStates = request.protectedRangeStates.map((state) => ({
    sheetName: resolveSheetName(state.sheetId),
    ranges: state.ranges,
  }))
  const pageSetupStates = request.pageSetupStates.map(({ sheetId, ...state }) => ({
    sheetName: resolveSheetName(sheetId),
    ...state,
  }))
  const noteStates = request.noteStates.map(({ sheetId, notes }) => ({
    sheetName: resolveSheetName(sheetId),
    notes,
  }))
  const visualAdditions = request.visualAdditions.map((addition) => ({
    sheetName: resolveSheetName(addition.sheetId),
    anchor: addition.anchor,
    chart: addition.chart,
    shape: addition.shape,
    image: addition.image,
  }))
  const tableAdditions = request.tableAdditions.map((table) => ({
    sheetName: resolveSheetName(table.sheetId),
    area: table.area,
    name: table.name,
    columnNames: table.columnNames,
    style: table.style,
    bandedRows: table.bandedRows,
  }))
  const pivotAdditions = request.pivotAdditions.map((pivot) => ({
    sheetName: resolveSheetName(pivot.sheetId),
    sourceSheetName: resolveSheetName(pivot.sourceSheetId),
    sourceArea: pivot.sourceArea,
    location: pivot.location,
    name: pivot.name,
    fieldNames: pivot.fieldNames,
    rowFieldIndices: pivot.rowFieldIndices,
    columnFieldIndex: pivot.columnFieldIndex,
    pageFieldIndices: pivot.pageFieldIndices,
    rowItems: pivot.rowItems,
    rowLevelItems: pivot.rowLevelItems,
    rowLines: pivot.rowLines,
    columnItems: pivot.columnItems,
    columnFieldIndices: pivot.columnFieldIndices,
    colLevelItems: pivot.colLevelItems,
    colLines: pivot.colLines,
    groupings: pivot.groupings,
    filters: pivot.filters,
    rowHiddenItems: pivot.rowHiddenItems,
    colHiddenItems: pivot.colHiddenItems,
    values: pivot.values,
  }))
  const sparklineAdditions = request.sparklineAdditions.map(({ sheetId, ...group }) => ({
    sheetName: resolveSheetName(sheetId),
    ...group,
  }))
  // Recalculated formula values: sheetId → final sheet name, the same
  // resolution the cell edits use.
  const formulaValuesBySheet = new Map<
    string,
    { row: number; column: number; value: string | number | boolean | null | { error: string } }[]
  >()
  for (const cell of request.formulaValues) {
    const sheetName = resolveSheetName(cell.sheetId)
    const list = formulaValuesBySheet.get(sheetName) ?? []
    list.push({ row: cell.row, column: cell.column, value: cell.value })
    formulaValuesBySheet.set(sheetName, list)
  }
  const formulaValues = [...formulaValuesBySheet].map(([sheetName, cells]) => ({
    sheetName,
    cells,
  }))
  // Output-area expansion from layout growth: sheetId → sheet name; the part
  // path is resolved by the gateway.
  const pivotRefreshUpdates = request.pivotRefreshUpdates.map((update) => ({
    cachePath: update.cachePath,
    sheetName: resolveSheetName(update.sheetId),
    newOutputRef: update.newOutputRef,
    ...(update.relayout === undefined
      ? {}
      : {
          relayout: (({ sheetId: _sheetId, sourceSheetId, ...rest }) => ({
            ...rest,
            sourceSheetName: resolveSheetName(sourceSheetId),
          }))(update.relayout),
        }),
  }))
  // The snapshot, not the live path: the save base is the bytes this session's
  // pending edits were made against. Visual edits are located by
  // package-absolute drawingPath, so they need no sheet-name mapping.
  // A row projection is valid for cell edits and cached formula values. Global
  // rewrites still use the full-part path, which reports the allocation limit.
  const wholeSheetChanges =
    request.structuralOps.length ||
    request.sheetOps.length ||
    request.bulkConstantFills?.length ||
    request.filterStates.length ||
    request.pivotAdditions.length ||
    request.pivotRefreshUpdates.length ||
    request.tableAdditions.length
  if (!wholeSheetChanges && source.prepareRows) {
    const rows = new Map<string, number[]>()
    for (const edit of [
      ...edits,
      ...formulaValues.flatMap((sheet) =>
        sheet.cells.map((cell) => ({ ...cell, sheetName: sheet.sheetName })),
      ),
    ]) {
      const selected = rows.get(edit.sheetName) ?? []
      selected.push(edit.row + 1)
      rows.set(edit.sheetName, selected)
    }
    await source.prepareRows(rows)
  }
  const plan = await planCellEditsToXlsx(
    source,
    edits,
    structuralOps,
    request.chartEdits,
    sheetPlan,
    filterStates,
    hyperlinkEdits,
    cfStates,
    dvStates,
    sheetProtections,
    request.definedNamesState,
    visualAdditions,
    pageSetupStates,
    noteStates,
    tableAdditions,
    pivotAdditions,
    request.pivotCacheRefreshPaths,
    pivotRefreshUpdates,
    request.visualEdits,
    sparklineAdditions,
    formulaValues,
    request.themeState,
    request.workbookProtectionState,
    protectedRangeStates,
    bulkConstantFills,
  )
  return source.finishPlan?.(plan) ?? plan
}
