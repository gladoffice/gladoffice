// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { StreamingEntrySource, BrowserMutationPlan } from './streaming-save'
import type { WorkbookSaveRequest } from '../shared/desktop-api'
import {
  planCellEditsToXlsx,
  type CellEdit,
  type SheetStructuralOps,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-core'
import { addedSheetRef, type SheetEditPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { setChartPartPatch } from '@gladoffice/xlsx-gateway/gateway/xlsx-chart'
import { chartAxesPatch } from '@gladoffice/sheets-core/chart-axes'

// Chart edits' major unit, secondary axes and trendlines (docs/spec/sheets-agent.md, Chart axes)
setChartPartPatch(chartAxesPatch)

export async function planWorkbookChanges(
  source: StreamingEntrySource,
  session: { sheetNames: Map<string, string> },
  request: WorkbookSaveRequest,
): Promise<BrowserMutationPlan> {
  // Sheet ops resolve first: added sheets have Univer ids the session map
  // doesn't know, so cell edits into them resolve through the op's name.
  const addedSheetNames = new Map<string, string>()
  // Added sheet id → file name of the sheet whose part seeds the new part.
  const duplicateSources = new Map<string, string>()
  const renames: { sheetName: string; newName: string }[] = []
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
      const sourceName = session.sheetNames.get(op.sourceSheetId)
      if (!sourceName) throw new Error(`Unknown duplicate source ${op.sourceSheetId}.`)
      addedSheetNames.set(op.sheetId, op.name)
      duplicateSources.set(op.sheetId, sourceName)
      continue
    }
    if (op.kind === 'reorder-sheets') {
      orderChanged = true
      continue
    }
    const sheetName = addedSheetNames.get(op.sheetId) ?? session.sheetNames.get(op.sheetId)
    if (!sheetName) throw new Error(`Unknown worksheet ${op.sheetId}.`)
    if (op.kind === 'rename-sheet') renames.push({ sheetName, newName: op.newName })
    else if (op.kind === 'set-sheet-hidden') {
      hiddenChanges.push({ sheetId: op.sheetId, hidden: op.hidden })
    } else removals.push(sheetName)
  }
  const renameByOriginal = new Map(renames.map((rename) => [rename.sheetName, rename.newName]))
  /// the sheet's name: an added sheet's final name, else its file name
  const resolveSheetName = (sheetId: string): string => {
    const sheetName = addedSheetNames.get(sheetId) ?? session.sheetNames.get(sheetId)
    if (!sheetName) throw new Error(`Unknown worksheet ${sheetId}.`)
    return sheetName
  }
  // Payloads address a sheet by identity, never by a name another tab may take in this
  // save: an added sheet by its place in the plan's additions, a file sheet by file name.
  const addedRefs = new Map(
    [...addedSheetNames.keys()].map((id, index) => [id, addedSheetRef(index)]),
  )
  const sheetAddress = (sheetId: string): string =>
    addedRefs.get(sheetId) ?? resolveSheetName(sheetId)
  let sheetPlan: SheetEditPlan | undefined
  if (request.sheetOps.length > 0) {
    sheetPlan = {
      renames,
      additions: [...addedSheetNames].map(([sheetId, name]) => ({
        name,
        sourceSheetName: duplicateSources.get(sheetId),
      })),
      removals,
      hiddenChanges: hiddenChanges.map(({ sheetId, hidden }) => ({
        sheetName: sheetAddress(sheetId),
        hidden,
      })),
      orderChanged,
      order: request.sheetOrder.map((sheetId) => {
        const original = resolveSheetName(sheetId)
        return addedSheetNames.has(sheetId)
          ? original
          : (renameByOriginal.get(original) ?? original)
      }),
    }
  }

  const edits: CellEdit[] = request.edits.map((edit) => ({
    sheetName: sheetAddress(edit.sheetId),
    row: edit.row,
    column: edit.column,
    writeValue: edit.writeValue,
    cell: { value: edit.value, formula: edit.formula },
    style: edit.style,
    rich: edit.rich,
    styleReset: edit.styleReset,
  }))
  const bulkConstantFills = (request.bulkConstantFills ?? []).map(({ sheetId, ...fill }) => ({
    sheetName: sheetAddress(sheetId),
    ...fill,
  }))
  const opsBySheet = new Map<string, SheetStructuralOps['ops'][number][]>()
  for (const op of request.structuralOps) {
    const sheetName = sheetAddress(op.sheetId)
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
    sheetName: sheetAddress(state.sheetId),
    filter: state.filter,
    hiddenRows: state.hiddenRows,
    visibilityRange: state.visibilityRange,
  }))
  const linksBySheet = new Map<string, { row: number; column: number; target: string | null }[]>()
  for (const link of request.hyperlinkEdits) {
    const sheetName = sheetAddress(link.sheetId)
    const sheetLinks = linksBySheet.get(sheetName) ?? []
    sheetLinks.push({ row: link.row, column: link.column, target: link.target })
    linksBySheet.set(sheetName, sheetLinks)
  }
  const hyperlinkEdits = [...linksBySheet].map(([sheetName, links]) => ({
    sheetName,
    edits: links,
  }))
  const cfStates = request.cfStates.map((state) => ({
    sheetName: sheetAddress(state.sheetId),
    rules: state.rules,
  }))
  const dvStates = request.dvStates.map((state) => ({
    sheetName: sheetAddress(state.sheetId),
    rules: state.rules,
  }))
  const sheetProtections = request.sheetProtections.map((state) => ({
    sheetName: sheetAddress(state.sheetId),
    protected: state.protected,
  }))
  const protectedRangeStates = request.protectedRangeStates.map((state) => ({
    sheetName: sheetAddress(state.sheetId),
    ranges: state.ranges,
  }))
  const pageSetupStates = request.pageSetupStates.map(({ sheetId, ...state }) => ({
    sheetName: sheetAddress(sheetId),
    ...state,
  }))
  const noteStates = request.noteStates.map(({ sheetId, notes }) => ({
    sheetName: sheetAddress(sheetId),
    notes,
  }))
  const visualAdditions = request.visualAdditions.map((addition) => ({
    sheetName: sheetAddress(addition.sheetId),
    anchor: addition.anchor,
    chart: addition.chart,
    shape: addition.shape,
    image: addition.image,
  }))
  const tableAdditions = request.tableAdditions.map((table) => ({
    sheetName: sheetAddress(table.sheetId),
    area: table.area,
    name: table.name,
    columnNames: table.columnNames,
    style: table.style,
    bandedRows: table.bandedRows,
  }))
  const pivotAdditions = request.pivotAdditions.map((pivot) => ({
    // a new pivot never shares a save with sheet changes, so its sheets are file names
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
    sheetName: sheetAddress(sheetId),
    ...group,
  }))
  // Recalculated formula values: sheetId → file sheet name, the same
  // resolution the cell edits use.
  const formulaValuesBySheet = new Map<
    string,
    { row: number; column: number; value: string | number | boolean | null | { error: string } }[]
  >()
  for (const cell of request.formulaValues) {
    const sheetName = sheetAddress(cell.sheetId)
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
