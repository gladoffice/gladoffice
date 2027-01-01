// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { StreamingEntrySource, BrowserMutationPlan } from './streaming-save'
import type { WorkbookSaveRequest } from '../shared/desktop-api'
import {
  planCellEditsToXlsx,
  type CellEdit,
  type SheetStructuralOps,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetEditPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import type { StructuralOp } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { REMOVED_SHEET, sheetsOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { setChartPartPatch } from '@gladoffice/xlsx-gateway/glad/chart-patch'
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
  const removed = new Set<string>()
  // the sheets with operations and those a block went to, deleted ones among them
  const replayed = new Set(
    request.structuralOps.flatMap(({ sheetId, ...op }) =>
      sheetsOf({ sheetName: sheetId, ops: [op as StructuralOp] }),
    ),
  )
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
    const added = addedSheetNames.has(op.sheetId)
    if (!added && !session.sheetNames.has(op.sheetId))
      throw new Error(`Unknown worksheet ${op.sheetId}.`)
    if (op.kind === 'remove-sheet') removed.add(op.sheetId)
    if (op.kind === 'rename-sheet' || replayed.has(op.sheetId))
      (added ? addedSheetNames : renamedTo).set(
        op.sheetId,
        op.kind === 'rename-sheet' ? op.newName : `${REMOVED_SHEET}${removed.size}`,
      )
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
    const sheetsMade = [...addedSheetNames].map(([sheetId, name]) => {
      const source = duplicateSources.get(sheetId)
      return {
        sheetId,
        name,
        sourceSheetName: source === undefined ? undefined : resolveSheetName(source),
      }
    })
    sheetPlan = {
      renames: [...renamedTo].map(([sheetId, newName]) => ({
        sheetName: session.sheetNames.get(sheetId)!,
        newName,
      })),
      additions: sheetsMade.filter(({ sheetId }) => !removed.has(sheetId)),
      removals: [...removed].filter((id) => !addedSheetNames.has(id)).map(resolveSheetName),
      passing: sheetsMade.filter(({ sheetId }) => removed.has(sheetId)),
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
    cell: { value: edit.value, formula: edit.formula, spills: edit.spills },
    style: edit.style,
    rich: edit.rich,
    styleReset: edit.styleReset,
  }))
  const cellImageAdditions = request.edits.flatMap(({ sheetId, row, column, picture }) => {
    const [, type, base64] =
      /^data:(image\/(?:png|jpeg|gif));base64,(.*)$/s.exec(picture ?? '') ?? []
    const mediaType = type as 'image/png' | 'image/jpeg' | 'image/gif'
    return base64 ? [{ sheetName: resolveSheetName(sheetId), row, column, mediaType, base64 }] : []
  })
  const bulkConstantFills = (request.bulkConstantFills ?? []).map(({ sheetId, ...fill }) => ({
    sheetName: resolveSheetName(sheetId),
    ...fill,
  }))
  // in the order they happened, across sheets
  const structuralOps = request.structuralOps.map(({ sheetId, ...op }): SheetStructuralOps => {
    const { toSheet, into, ...rest } = { toSheet: undefined, into: undefined, ...op }
    const named = {
      ...rest,
      ...(toSheet === undefined ? {} : { toSheet: resolveSheetName(toSheet) }),
      ...(into === undefined ? {} : { into: (into as string[]).map(resolveSheetName) }),
    }
    return { sheetName: resolveSheetName(sheetId), ops: [named as StructuralOp] }
  })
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
  const cfStates = request.cfStates.map(({ sheetId, ...state }) => ({
    sheetName: resolveSheetName(sheetId),
    ...state,
  }))
  const dvStates = request.dvStates.map((state) => ({
    sheetName: resolveSheetName(state.sheetId),
    rules: state.rules,
  }))
  const sheetProtections = request.sheetProtections.map((state) => ({
    sheetName: resolveSheetName(state.sheetId),
    protected: state.protected,
    allow: state.allow,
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
  const pivotAdditions = request.pivotAdditions.map(({ sheetId, sourceSheetId, ...pivot }) => ({
    ...pivot,
    sheetName: resolveSheetName(sheetId),
    sourceSheetName: resolveSheetName(sourceSheetId),
  }))
  const sparklineAdditions = request.sparklineAdditions.map(({ sheetId, ...group }) => ({
    sheetName: resolveSheetName(sheetId),
    ...group,
  }))
  // Output-area expansion from layout growth: sheetId → sheet name; the part
  // path is resolved by the gateway.
  const pivotRefreshUpdates = request.pivotRefreshUpdates.map((update) => ({
    path: update.path,
    cachePath: update.cachePath,
    sheetName: resolveSheetName(update.sheetId),
    newOutputRef: update.newOutputRef,
    layout: update.layout,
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
    request.pivotRemovals?.length ||
    request.pivotRefreshUpdates.length ||
    request.tableGrowth?.length ||
    request.tableAdditions.length
  if (!wholeSheetChanges && source.prepareRows) {
    const rows = new Map<string, number[]>()
    const values = new Map<string, { row: number; column: number }[]>()
    for (const edit of edits) {
      const selected = rows.get(edit.sheetName) ?? []
      selected.push(edit.row + 1)
      rows.set(edit.sheetName, selected)
      if (!edit.writeValue) continue
      let cells = values.get(edit.sheetName)
      if (!cells) values.set(edit.sheetName, (cells = []))
      cells.push({ row: edit.row, column: edit.column })
    }
    await source.prepareRows(rows, values)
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
    // no recalculated value is written (spreadsheet.md, Formula results in the saved file)
    [],
    request.themeState,
    request.workbookProtectionState,
    protectedRangeStates,
    bulkConstantFills,
    [],
    [],
    cellImageAdditions,
    null,
    null,
    null,
    [],
    request.tableGrowth?.map(({ sheetId, ...growth }) => ({
      ...growth,
      sheetName: resolveSheetName(sheetId),
    })),
    request.pivotRemovals?.map(({ sheetId, name }) => ({
      sheetName: resolveSheetName(sheetId),
      name,
    })),
  )
  return source.finishPlan?.(plan) ?? plan
}
