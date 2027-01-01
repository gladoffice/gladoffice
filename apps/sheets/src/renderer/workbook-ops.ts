// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Workbook operation appliers for the sheets renderer.
 *
 * AI DSL operations (pivot / table / table-column adds) and pivot dialog
 * helpers applied against the live Univer runtime. Extracted from App.tsx;
 * every function receives its runtime and state explicitly.
 */
import { isDefaultFormat, type Nullable } from '@univerjs/core'
import { TableManager } from '@univerjs/preset-sheets-table'
import { constantCell } from './univer-sync/cell-text'
import type {
  AddPivotOperation,
  AddTableColumnOperation,
  AddTableOperation,
  AddTableRowOperation,
  DeleteTableColumnOperation,
  DeleteTableRowOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { columnLabel, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { renameRefSheet } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { mapSeriesRefs } from './edit-journal-structure'
import {
  newColumnNames,
  tableColumnsDelete,
  tableColumnsInsert,
  tableRowsDelete,
  tableRowsInsert,
} from '@gladoffice/sheets-core/table-edits'
import { freeName } from '@gladoffice/sheets-core/free-name'
import {
  newPivotIndex,
  pivotCaption,
  pivotDefinition,
  releaseSources,
  sheetPivots,
  tableWithArea,
} from './sheet-pivots'
import { pivotNames, refuseTakenName, tableAndDefinedNames } from './workbook-names'
import {
  areasOverlap,
  PIVOT_SOURCE_COL_LIMIT,
  PIVOT_SOURCE_ROW_LIMIT,
  PivotLayoutError,
  type PivotArea,
  type PivotLayout,
  type PivotLayoutErrorCode,
  type PivotScalar,
} from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import {
  memberCaption,
  memberFormat,
  type PivotCaption,
} from '@gladoffice/xlsx-gateway/glad/pivot-members'
import { layoutPivot, pivotTaken, placePivot } from '@gladoffice/xlsx-gateway/glad/pivot-place'
import type { WorkbookVisualObject } from '../shared/desktop-api'
import {
  plainCellValue,
  recordPivotAdd,
  recordPivotCacheRefresh,
  recordPivotRefreshUpdate,
  recordTableAdd,
  removeTableAdd,
  updateTableAdd,
} from './edit-journal'
import type { ruleMutations } from './line-moves'
import { dataOf, referenceGrowth } from './reference-growth'
import { pushVisualUndo } from './univer-sync/visuals'
import { t } from './i18n/locale'
import { showToast } from '@gladoffice/ui/toast-bus'
import type { PivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { applyFormatPatchToRange } from './univer-sync'
import { putFilter, sheetFilterOn } from './univer-sync/grid-filters'
import { aiBulkUndoGate, isWholeInGrid } from './univer-state'
import type { LazyWorkbookState, UniverRuntime, UniverWorksheet } from './univer-state'

type UniverRange = ReturnType<UniverWorksheet['getRange']>

export function applyAiTableAdd(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: AddTableOperation,
): void {
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(op.sheetId)
  if (!worksheet) throw new Error(`Unknown sheet: ${op.sheetId}`)
  const bounds = parseRange(op.range)
  if (bounds.endRow <= bounds.startRow) {
    throw new Error(t('appTableNeedsRows'))
  }
  const width = bounds.endColumn - bounds.startColumn + 1
  if (width > 1_000) throw new Error(t('appTableTooWide'))
  const names = tableAndDefinedNames(runtime, state)
  const name = op.name ?? freeName('Table', names)
  refuseTakenName(names, name, 'appTableNameUsed')
  for (const table of state.editJournal.tableAdds) {
    if (table.sheetId !== op.sheetId) continue
    const apart =
      bounds.endRow < table.area.startRow ||
      table.area.endRow < bounds.startRow ||
      bounds.endColumn < table.area.startColumn ||
      table.area.endColumn < bounds.startColumn
    if (!apart) {
      throw new Error(t('appTableOverlapsSession', { name: table.name }))
    }
  }
  // The save refuses a table over the sheet auto-filter (a table keeps its own
  // filter), so it is refused here, before anything changes.
  const filter = sheetFilterOn(runtime, state, op.sheetId)?.range
  if (filter && areasOverlap(bounds, filter))
    throw new Error(t('appTableOverlapsFilter', { range: areaText(filter) }))
  const headerValues =
    worksheet.getRange(bounds.startRow, bounds.startColumn, 1, width).getValues()[0] ?? []
  const columnNames: string[] = []
  const used = new Set<string>()
  for (let index = 0; index < width; index += 1) {
    const raw = String(headerValues[index] ?? '')
      .trim()
      .slice(0, 255)
    const base = raw.length === 0 ? `Column${index + 1}` : raw
    let candidate = base
    for (let suffix = 2; used.has(candidate.toLowerCase()); suffix += 1) {
      candidate = `${base.slice(0, 255 - String(suffix).length)}${suffix}`
    }
    used.add(candidate.toLowerCase())
    columnNames.push(candidate)
    if (candidate !== raw) {
      worksheet.getRange(bounds.startRow, bounds.startColumn + index).setValue(candidate)
    }
  }
  // Rendering is best-effort (the facade call is async); the journal entry
  // below is what the save writes, and the gateway re-checks conflicts.
  void worksheet.addTable(
    name,
    {
      startRow: bounds.startRow,
      startColumn: bounds.startColumn,
      endRow: bounds.endRow,
      endColumn: bounds.endColumn,
    },
    `ai-table-${state.editJournal.tableAdds.length + 1}-${Date.now().toString(36)}`,
  )
  const entry = {
    sheetId: op.sheetId,
    area: {
      startRow: bounds.startRow,
      startColumn: bounds.startColumn,
      endRow: bounds.endRow,
      endColumn: bounds.endColumn,
    },
    name,
    columnNames,
    ...(op.style === undefined ? {} : { style: op.style }),
    bandedRows: op.bandedRows ?? true,
  }
  recordTableAdd(state.editJournal, entry)
}

/**
 * AI delete_table: drops a session-added table from the save and from the grid (its
 * cells stay). Tables from the file are refused (the save cannot remove them).
 */
export function applyAiTableDelete(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: { sheetId: string; tableName: string },
): void {
  const journal = state.editJournal
  const entry = journal.tableAdds.find(
    (table) =>
      table.sheetId === op.sheetId && table.name.toLowerCase() === op.tableName.toLowerCase(),
  )
  if (!entry) throw new Error(t('appTableNotDeletable', { name: op.tableName }))
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const live = workbook?.getTableInfoByName?.(entry.name)
  // not awaited: the table is gone already, and the rest belongs to the same write
  if (live) void workbook?.getSheetBySheetId(op.sheetId)?.removeTable(live.id)
  releaseSources(state, entry.name)
  removeTableAdd(journal, op.sheetId, entry.name)
  putFilter(runtime, state, op.sheetId, entry.name, undefined)
}

/// AI add_table_row: inserts one or more rows into a session-added table.
/// The row index is 1-based within the data region (header = row 0).
export function applyAiTableRowAdd(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: AddTableRowOperation,
  rulesFor: typeof ruleMutations,
): void {
  const tableEntry = state.editJournal.tableAdds.find(
    (t) => t.sheetId === op.sheetId && t.name.toLowerCase() === op.tableName.toLowerCase(),
  )
  if (!tableEntry) throw new Error(`Table "${op.tableName}" not found in session journal.`)
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(op.sheetId)
  if (!worksheet) throw new Error(`Unknown sheet: ${op.sheetId}`)
  const { area } = tableEntry
  const edit = tableRowsInsert(area, op.row, op.count ?? 1)
  worksheet.insertRowsBefore(edit.index, edit.count)
  updateTableAdd(state.editJournal, op.sheetId, op.tableName, { area: edit.area })
  if (!edit.append) return
  const growth = { kind: 'grow', area: dataOf(area, 1), headers: 1, rows: [edit.count] } as const
  const grow = referenceGrowth(runtime, rulesFor, op.sheetId, growth)
  grow(false)
  pushVisualUndo(runtime, { undo: () => grow(true), redo: () => grow(false) })
}

/// AI delete_table_row: removes one or more rows from a session-added table.
export function applyAiTableRowDelete(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: DeleteTableRowOperation,
): void {
  const tableEntry = state.editJournal.tableAdds.find(
    (t) => t.sheetId === op.sheetId && t.name.toLowerCase() === op.tableName.toLowerCase(),
  )
  if (!tableEntry) throw new Error(`Table "${op.tableName}" not found in session journal.`)
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(op.sheetId)
  if (!worksheet) throw new Error(`Unknown sheet: ${op.sheetId}`)
  const edit = tableRowsDelete(tableEntry.area, op.row, op.count ?? 1)
  worksheet.deleteRows(edit.index, edit.count)
  updateTableAdd(state.editJournal, op.sheetId, op.tableName, { area: edit.area })
}

/// AI delete_table_column: removes one or more columns from a session-added table.
export function applyAiTableColumnDelete(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: DeleteTableColumnOperation,
): void {
  const tableEntry = state.editJournal.tableAdds.find(
    (t) => t.sheetId === op.sheetId && t.name.toLowerCase() === op.tableName.toLowerCase(),
  )
  if (!tableEntry) throw new Error(`Table "${op.tableName}" not found in session journal.`)
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(op.sheetId)
  if (!worksheet) throw new Error(`Unknown sheet: ${op.sheetId}`)
  const edit = tableColumnsDelete(tableEntry.area, op.column, op.count ?? 1)
  const newCols = [...tableEntry.columnNames]
  newCols.splice(op.column - 1, edit.count)
  worksheet.deleteColumns(edit.index, edit.count)
  updateTableAdd(state.editJournal, op.sheetId, op.tableName, {
    area: edit.area,
    columnNames: newCols,
  })
}

/** Renames a live Univer table's columns from `from` (0-based in the table) on. */
function renameLiveTableColumns(
  runtime: UniverRuntime,
  tableName: string,
  from: number,
  names: readonly string[],
): void {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const info = workbook?.getTableInfoByName?.(tableName)
  if (!workbook || !info) return
  const table = runtime.univer
    .__getInjector()
    .get(TableManager)
    .getTableById(workbook.getId(), info.id)
  names.forEach((name, offset) => {
    const column = table?.getTableColumnByIndex(from + offset)
    if (column) column.fromJSON({ ...column.toJSON(), displayName: name })
  })
}

export function applyAiTableColumnAdd(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: AddTableColumnOperation,
): void {
  const tableEntry = state.editJournal.tableAdds.find(
    (t) => t.sheetId === op.sheetId && t.name.toLowerCase() === op.tableName.toLowerCase(),
  )
  if (!tableEntry) throw new Error(`Table "${op.tableName}" not found in session journal.`)
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(op.sheetId)
  if (!worksheet) throw new Error(`Unknown sheet: ${op.sheetId}`)
  const edit = tableColumnsInsert(tableEntry.area, op.column, op.count ?? 1)
  const count = edit.count
  const insertTableCol = edit.index - tableEntry.area.startColumn + 1
  worksheet.insertColumnsBefore(edit.index, count)
  const newCols = [...tableEntry.columnNames]
  newCols.splice(insertTableCol - 1, 0, ...newColumnNames(op.columnName, count))
  // Write the header cell(s) so the worksheet reflects the new name(s)
  for (let i = 0; i < count; i += 1) {
    worksheet
      .getRange(tableEntry.area.startRow, edit.index + i)
      .setValue(newCols[insertTableCol - 1 + i] ?? '')
  }
  // The live table draws its header from its own column names, which the inserted
  // columns got generated (Column4): give them the requested names, as the save does.
  renameLiveTableColumns(
    runtime,
    op.tableName,
    insertTableCol - 1,
    newCols.slice(insertTableCol - 1, insertTableCol - 1 + count),
  )
  updateTableAdd(state.editJournal, op.sheetId, op.tableName, {
    area: edit.area,
    columnNames: newCols,
  })
}

const pivotRow = (row: readonly (string | number | null)[]) =>
  row.map((value) => constantCell(value, false))

/// Width-independent pivot source read. getValues() goes through the view
/// interceptors, which clip numbers to the column width (#### fill,
/// budget-limited General) — lies that must not become pivot labels,
/// aggregates, saved sharedItems, or recompute keys (a date column displayed
/// as #### broke timeline binding and slicer recompute).
export function readPivotSourceGrid(range: {
  getRawValues(): unknown[][]
  getCellDatas(): Nullable<{ t?: unknown }>[][]
}): PivotScalar[][] {
  const cells = range.getCellDatas()
  return (range.getRawValues() as PivotScalar[][]).map((row, r) =>
    row.map((value, c) => plainCellValue(value, cells[r]?.[c]?.t) as PivotScalar),
  )
}

const LAYOUT_ERROR_KEYS = {
  sourceNeedsRows: 'appPivotSourceNeedsRows',
  sourceRowLimit: 'appPivotSourceRowLimit',
  sourceColLimit: 'appPivotSourceColLimit',
  headerBlank: 'appPivotHeaderBlank',
  headerDuplicate: 'appPivotHeaderDuplicate',
  fieldNotHeader: 'appPivotFieldNotHeader',
  calcFieldNameClash: 'appCalcFieldNameClash',
  calcFieldNameDuplicate: 'appCalcFieldNameDuplicate',
  valueFilterFieldMissing: 'appValueFilterFieldMissing',
  tooManyRowItems: 'appPivotTooManyRowItems',
  tooManyColItems: 'appPivotTooManyColItems',
  tooManyColLines: 'appPivotTooManyColLines',
  tooManyRowLines: 'appPivotTooManyRowLines',
  needsValues: 'appPivotNeedsValues',
} satisfies Partial<Record<PivotLayoutErrorCode, Parameters<typeof t>[0]>>

/** Lays a PivotTable's new cells over its old ones and touches no cell of neither. What else stands
 *  where it grows refuses it, a formula also when it shows an empty text. */
function replacePivotCells(
  sheet: UniverWorksheet,
  old: PivotArea,
  at: { row: number; column: number },
  block: readonly (readonly (string | number | null)[])[],
  refusal: 'appPivotRelayoutOverlap' | 'appPivotGrowConflict',
): void {
  const now = sheet.getRange(at.row, at.column, block.length, block[0]!.length)
  const formulas = now.getFormulas()
  const isTaken = now.getValues().some((line, r) =>
    line.some((value, c) => {
      const [row, column] = [at.row + r, at.column + c]
      const cell = { startRow: row, endRow: row, startColumn: column, endColumn: column }
      return ((value ?? '') !== '' || formulas[r]![c]) && !areasOverlap(cell, old)
    }),
  )
  if (isTaken) throw new Error(t(refusal))
  const [rows, columns] = [old.endRow - old.startRow + 1, old.endColumn - old.startColumn + 1]
  sheet
    .getRange(old.startRow, old.startColumn, rows, columns)
    .setValues(Array.from({ length: rows }, () => pivotRow(Array<null>(columns).fill(null))))
  now.setValues(block.map(pivotRow))
}

export function applyAiPivotAdd(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: AddPivotOperation,
  relayout?: {
    readonly pivotPath: string
    readonly cachePath: string
    readonly oldBounds: {
      startRow: number
      startColumn: number
      endRow: number
      endColumn: number
    }
  },
): void {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const sourceSheet = workbook?.getSheetBySheetId(op.sheetId)
  const targetSheetId = op.targetSheetId ?? op.sheetId
  const targetSheet = workbook?.getSheetBySheetId(targetSheetId)
  if (!sourceSheet) throw new Error(`Unknown sheet: ${op.sheetId}`)
  if (!targetSheet) throw new Error(`Unknown sheet: ${targetSheetId}`)
  if (
    state.editJournal.sheets.added.has(op.sheetId) ||
    state.editJournal.sheets.added.has(targetSheetId)
  ) {
    throw new Error(t('appPivotOnAddedSheet'))
  }
  if (!isWholeInGrid(state, op.sheetId)) throw new Error(t('appPivotNeedsFullLoad'))
  const source = parseRange(op.sourceRange)
  const sourceRows = source.endRow - source.startRow + 1
  const sourceColumns = source.endColumn - source.startColumn + 1
  if (sourceRows < 2) throw new Error(t('appPivotSourceNeedsRows'))
  if (sourceRows > PIVOT_SOURCE_ROW_LIMIT) throw new Error(t('appPivotSourceRowLimit'))
  if (sourceColumns > PIVOT_SOURCE_COL_LIMIT) throw new Error(t('appPivotSourceColLimit'))

  const sourceCells = sourceSheet.getRange(
    source.startRow,
    source.startColumn,
    sourceRows,
    sourceColumns,
  )
  const grid = readPivotSourceGrid(sourceCells)
  let layout: PivotLayout
  try {
    layout = layoutPivot(grid, sourceCells.getNumberFormats(), op, state.file.date1904 === true, {
      subtotal: t('appPivotSubtotal'),
      grandTotal: 'Grand Total',
      caption: pivotCaption(state),
    })
  } catch (err) {
    if (err instanceof PivotLayoutError) {
      // a code without a key comes from an agent's op only, no dialog can cause it
      const key = Object.entries(LAYOUT_ERROR_KEYS).find(([code]) => code === err.code)?.[1]
      throw new Error(key ? t(key, err.params) : err.message, { cause: err })
    }
    throw err
  }
  const { width } = layout
  const { anchor, matrix, headerRows, block, location } = placePivot(layout, op.targetCell)
  const height = matrix.length
  if (targetSheetId === op.sheetId && areasOverlap(block, source)) {
    throw new Error(t('appPivotOverlapSource'))
  }
  const targetMeta = state.file.sheets.find((sheet) => sheet.id === targetSheetId)
  const { pivotAdds } = state.editJournal
  const edited = relayout ? newPivotIndex(state, relayout.pivotPath) : -1
  for (const { path, name, outputRef } of sheetPivots(state, targetSheetId)) {
    if (path === relayout?.pivotPath) continue
    const filters = pivotDefinition(state, path)?.pageFields.length ?? 0
    if (!areasOverlap(block, pivotTaken(parseRange(outputRef), filters))) continue
    throw new Error(
      newPivotIndex(state, path) < 0
        ? t('appPivotOverlapExisting')
        : t('appPivotOverlapSession', { name: name ?? '' }),
    )
  }

  // When editing a pivot of the file, name is just a placeholder — the saver
  // keeps the original name from the file.
  const names = pivotNames(state)
  const name = relayout
    ? (pivotAdds[edited]?.name ?? 'PivotEdit')
    : (op.name ?? freeName('Pivot', names))
  if (!relayout) refuseTakenName(names, name, 'appPivotNameUsed')

  if (relayout) {
    const old = relayout.oldBounds
    replacePivotCells(targetSheet, old, anchor, matrix, 'appPivotRelayoutOverlap')
  } else {
    targetSheet.getRange(anchor.row, anchor.column, height, width).setValues(matrix.map(pivotRow))
  }

  // a format covers the data rows and the grand total, as Excel formats them
  const dataHeight = height - headerRows
  for (const { columnOffset, format } of layout.numberFormats) {
    if (dataHeight <= 0) break
    const colIdx = anchor.column + columnOffset
    const startR = anchor.row + headerRows
    const rangeStr = `${columnLabel(colIdx)}${startR + 1}:${columnLabel(colIdx)}${startR + dataHeight}`
    applyFormatPatchToRange(targetSheet.getRange(rangeStr), { numberFormat: format })
  }

  const levels = layout.definition.rowFieldIndices.length
  const heads = (row: number) =>
    targetSheet.getRange(row, anchor.column + levels, 1, width - levels)
  for (const { rowOffset, format } of layout.headerFormats) {
    const row = anchor.row + headerRows - layout.headerRows + rowOffset
    applyFormatPatchToRange(heads(row), { numberFormat: format })
  }
  // the head of a column of numbers stands right, as they do
  if (!relayout && width > levels)
    applyFormatPatchToRange(heads(anchor.row + headerRows - 1), { horizontalAlign: 'right' })

  const additionPayload: Parameters<typeof recordPivotAdd>[1] = {
    sheetId: targetSheetId,
    sourceSheetId: op.sheetId,
    sourceArea: {
      startRow: source.startRow,
      startColumn: source.startColumn,
      endRow: source.endRow,
      endColumn: source.endColumn,
    },
    sourceTable: tableWithArea(state, op.sheetId, source),
    location,
    name,
    ...layout.definition,
  }
  if (edited >= 0) {
    pivotAdds[edited] = additionPayload
    return
  }
  if (relayout) {
    const newOutputRef =
      `${columnLabel(location.startColumn)}${location.startRow + 1}` +
      `:${columnLabel(location.endColumn)}${location.endRow + 1}`
    recordPivotCacheRefresh(state.editJournal, relayout.cachePath)
    recordPivotRefreshUpdate(
      state.editJournal,
      relayout.pivotPath,
      relayout.cachePath,
      targetSheetId,
      newOutputRef,
      { relayout: additionPayload },
    )
    // The old in-memory definition is stale: after deletion, refresh/slicers
    // are disabled for it until save-and-reopen; saving reopens the session and
    // re-parses the newly written definition.
    state.pivotDefinitions.delete(relayout.pivotPath)
    const staleRange = targetMeta?.pivotRanges.find(
      (range) =>
        range.startRow === relayout.oldBounds.startRow &&
        range.startColumn === relayout.oldBounds.startColumn &&
        range.endRow === relayout.oldBounds.endRow &&
        range.endColumn === relayout.oldBounds.endColumn,
    )
    if (staleRange) {
      staleRange.endRow = location.endRow
      staleRange.endColumn = location.endColumn
    }
    const pivotMeta = targetMeta?.pivotTables.find((entry) => entry.path === relayout.pivotPath)
    if (pivotMeta) pivotMeta.outputRef = newOutputRef
    return
  }
  recordPivotAdd(state.editJournal, additionPayload)
}

export function renameChartRefsForSheet(
  state: LazyWorkbookState,
  oldName: string,
  newName: string,
): void {
  editChartRefs(state, (ref) => renameRefSheet(ref, oldName, newName))
}

/// Passes every chart reference the session holds through `change`; the key names the
/// chart, the series and which reference it is.
export function editChartRefs(
  state: LazyWorkbookState,
  change: (ref: string, key: string) => string,
): void {
  const editSeries = (chart: string) => mapSeriesRefs(chart, (ref, key) => ref && change(ref, key))
  const editVisual = (visual: WorkbookVisualObject): WorkbookVisualObject => {
    if (!visual.chart) return visual
    const series = visual.chart.series.map(editSeries(visual.id))
    return { ...visual, chart: { ...visual.chart, series } }
  }
  state.file.visuals.forEach((visual, at) => {
    state.file.visuals[at] = editVisual(visual)
  })
  state.editJournal.visualAdds.forEach((visual, at) => {
    state.editJournal.visualAdds[at] = editVisual(visual)
  })
  for (const [chartPath, edit] of state.editJournal.chartEdits) {
    if (edit.series === undefined && edit.seriesSet === undefined) continue
    const map = editSeries(chartPath)
    state.editJournal.chartEdits.set(chartPath, {
      ...edit,
      ...(edit.series === undefined ? {} : { series: edit.series.map(map) }),
      ...(edit.seriesSet === undefined ? {} : { seriesSet: edit.seriesSet.map(map) }),
    })
  }
}

/** What the cell of a member holds: a number itself, anything else as its text. */
function pivotMemberCell(
  definition: PivotDefinition,
  field: number,
  member: number,
): string | number {
  const x = definition.fieldItems[field]?.[member]?.x ?? -1
  const value = definition.fields[field]?.sharedItems[x]
  return typeof value === 'number' ? value : memberCaption(definition, field, member)
}

function pivotColLineLabel(
  definition: PivotDefinition,
  line: PivotDefinition['colLines'][number],
  caption: PivotCaption,
): string | number {
  if (line.t === 'grand') return 'Grand Total'
  if (line.t === 'blank') return ''
  const levels = line.t === 'data' ? definition.colFields.length : line.depth
  const parts: (string | number)[] = []
  for (let level = 0; level < levels; level += 1) {
    const field = definition.colFields[level]
    const member = line.members[level]
    if (field === undefined || member === null || member === undefined) continue
    parts.push(
      field === -2
        ? (definition.dataFields[member]?.name ?? '')
        : definition.colFields.length === 1
          ? pivotMemberCell(definition, field, member)
          : memberCaption(definition, field, member, caption),
    )
  }
  if (line.t === 'default') parts.push(t('appPivotSubtotal'))
  // Without column dimensions, the single data column's caption is the
  // data-field name.
  if (parts.length === 0) return definition.dataFields[line.dataField]?.name ?? ''
  return parts.length === 1 ? parts[0]! : parts.join(' ')
}

export function applyGrownPivotOutput(
  target: UniverWorksheet,
  grown: PivotDefinition,
  data: readonly (readonly (number | null)[])[],
  oldBounds: { startRow: number; startColumn: number; endRow: number; endColumn: number },
  caption: PivotCaption,
): string {
  const labelCols = Math.max(1, grown.rowFields.length)
  const { colFields } = grown
  // one column field has a row above the header, with the value's and the field's captions
  const captionRows = colFields.length === 1 && colFields[0] !== -2 ? 1 : 0
  if (grown.firstDataRow !== captionRows + 1 || grown.firstDataCol !== labelCols) {
    throw new Error(t('appPivotGrowUnsupported'))
  }
  const width = labelCols + (data[0]?.length ?? 0)
  const height = captionRows + 1 + data.length

  const newEndRow = oldBounds.startRow + height - 1
  const newEndColumn = oldBounds.startColumn + width - 1

  // Header row: row-field names + each column line's caption.
  const headerRow: (string | number | null)[] = [
    ...(grown.rowFields.length === 0
      ? ['']
      : grown.rowFields.map((field) =>
          field === -2 ? 'Values' : (grown.fields[field]?.name ?? ''),
        )),
    ...grown.colLines.map((line) => pivotColLineLabel(grown, line, caption)),
  ]

  // Row labels: data rows match the baked form (prefix members equal to the
  // previous data row stay blank), subtotal rows write the subtotal label at
  // their depth, and the grand-total row writes "Grand Total" in column 1.
  const block: (string | number | null)[][] = [headerRow]
  let previousMembers: readonly (number | null)[] | null = null
  grown.rowLines.forEach((line, index) => {
    const labels: (string | number | null)[] = new Array(labelCols).fill(null)
    if (line.t === 'grand') {
      labels[0] = 'Grand Total'
      previousMembers = null
    } else if (line.t === 'default') {
      for (let level = 0; level < line.depth && level < labelCols; level += 1) {
        const field = grown.rowFields[level]
        const member = line.members[level]
        if (field === undefined || member === null || member === undefined) continue
        labels[level] =
          field === -2
            ? (grown.dataFields[member]?.name ?? '')
            : pivotMemberCell(grown, field, member)
      }
      if (line.depth < labelCols) labels[line.depth] = t('appPivotSubtotal')
    } else if (line.t === 'data') {
      for (let level = 0; level < labelCols; level += 1) {
        const field = grown.rowFields[level]
        const member = line.members[level]
        if (field === undefined || member === null || member === undefined) continue
        if (previousMembers !== null && level < labelCols - 1) {
          let samePrefix = true
          for (let k = 0; k <= level; k += 1) {
            if (previousMembers[k] !== line.members[k]) {
              samePrefix = false
              break
            }
          }
          if (samePrefix) continue
        }
        labels[level] =
          field === -2
            ? (grown.dataFields[member]?.name ?? '')
            : pivotMemberCell(grown, field, member)
      }
      previousMembers = line.members
    }
    block.push([...labels, ...(data[index] ?? [])])
  })

  const at = { row: oldBounds.startRow, column: oldBounds.startColumn }
  // captions typed in Excel stay
  const said = target.getRange(at.row, at.column, captionRows + 1, labelCols + 1).getRawValues()
  const typed = (row: number, column: number) => (said[row]?.[column] ?? null) as string | null
  for (let column = 0; column < labelCols; column += 1)
    headerRow[column] = typed(captionRows, column) ?? headerRow[column]!
  if (captionRows)
    block.unshift(headerRow.map((_, column) => (column <= labelCols ? typed(0, column) : null)))
  const headerEnd = captionRows + 1
  const members = [
    ...grown.rowFields.map((field, column) => ({
      field,
      area: [headerEnd, column, data.length, 1] as const,
    })),
    ...colFields
      .slice(0, captionRows)
      .map((field) => ({ field, area: [captionRows, labelCols, 1, width - labelCols] as const })),
  ].flatMap(({ field, area: [row, column, rows, columns] }) => {
    if (field < 0) return []
    const range = [at.row + row, at.column + column, rows, columns] as const
    // a format that the numbers there have already stays, General too
    const before = target.getRange(...range)
    const shown = before
      .getRawValues()
      .flat()
      .findIndex((value) => typeof value === 'number')
    const format =
      shown < 0 ? memberFormat(grown.fields[field]!) : before.getNumberFormats().flat()[shown]
    return format && !isDefaultFormat(format) ? [{ range, format }] : []
  })
  replacePivotCells(target, oldBounds, at, block, 'appPivotGrowConflict')
  for (const { range, format } of members)
    applyFormatPatchToRange(target.getRange(...range), { numberFormat: format })

  return (
    `${columnLabel(oldBounds.startColumn)}${oldBounds.startRow + 1}` +
    `:${columnLabel(newEndColumn)}${newEndRow + 1}`
  )
}

/** Merges, and says how many filled cells that cleared (spreadsheet.md, Merging cells). */
export function mergeRange(range: UniverRange, across = false, notices?: string[]): void {
  const filled = (): number => {
    let count = 0
    range.forEach((_row, _column, cell) => {
      if (cell?.f || cell?.si || cell?.p || (cell?.v ?? '') !== '') count += 1
    })
    return count
  }
  const before = filled()
  if (across) range.mergeAcross()
  else range.merge()
  const count = before - filled()
  if (count <= 0) return
  const noUndo = aiBulkUndoGate.active && aiBulkUndoGate.dropped
  const message = t(noUndo ? 'appMergeClearedNoUndo' : 'appMergeCleared', { count })
  if (notices) notices.push(`merge_cells ${range.getA1Notation()}: ${message}`)
  else showToast(message, 'info')
}

/** Excel-style default name for an inserted sheet: the lowest free SheetN. */
export const nextSheetName = (taken: readonly string[]): string => freeName('Sheet', taken)
