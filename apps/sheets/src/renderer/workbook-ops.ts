// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Workbook operation appliers for the sheets renderer.
 *
 * AI DSL operations (pivot / table / table-column adds) and pivot dialog
 * helpers applied against the live Univer runtime. Extracted from App.tsx;
 * every function receives its runtime and state explicitly.
 */
import { isDefaultFormat } from '@univerjs/core'
import { TableManager } from '@univerjs/preset-sheets-table'
import { formatForMeasure } from './numfmt-fix'
import type {
  AddPivotOperation,
  AddTableColumnOperation,
  AddTableOperation,
  AddTableRowOperation,
  DeleteTableColumnOperation,
  DeleteTableRowOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { columnLabel, parseAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { renameRefSheet } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import {
  newColumnNames,
  tableColumnsDelete,
  tableColumnsInsert,
  tableRowsDelete,
  tableRowsInsert,
} from '@gladoffice/sheets-core/table-edits'
import {
  areasOverlap,
  buildPivotLayout,
  PIVOT_SOURCE_COL_LIMIT,
  PIVOT_SOURCE_ROW_LIMIT,
  PivotLayoutError,
  pivotOutputArea,
  type PivotLayout,
  type PivotLayoutErrorCode,
} from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import type { WorkbookVisualObject } from '../shared/desktop-api'
import {
  recordPivotAdd,
  recordPivotCacheRefresh,
  recordPivotRefreshUpdate,
  recordTableAdd,
  removeTableAdd,
  updateTableAdd,
} from './edit-journal'
import { t } from './i18n/locale'
import { showToast } from '@gladoffice/ui/toast-bus'
import type { OoXmlPivotConfig, PivotField } from './dialog-models'
import type { PivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import {
  applyFormatPatchToRange,
  attachVisualUndoToLastStep,
  nextSessionPivotName,
  nextSessionTableName,
  topUndoElement,
} from './univer-sync'
import { aiBulkUndoGate } from './univer-state'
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
  const name = op.name ?? nextSessionTableName(state.editJournal)
  if (
    state.editJournal.tableAdds.some((table) => table.name.toLowerCase() === name.toLowerCase())
  ) {
    throw new Error(t('appTableNameUsed', { name }))
  }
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
  const filter = worksheet.getFilter()
  if (filter) {
    const filterBounds = filter.getRange().getRange()
    if (
      bounds.startRow <= filterBounds.endRow &&
      filterBounds.startRow <= bounds.endRow &&
      bounds.startColumn <= filterBounds.endColumn &&
      filterBounds.startColumn <= bounds.endColumn
    ) {
      throw new Error(t('appTableOverlapsFilter', { range: filter.getRange().getA1Notation() }))
    }
  }
  const before = topUndoElement(runtime)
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
  // Undo (Ctrl/Cmd+Z, or an AI plan rolled back after a later failure) also
  // drops the table from the save, which frees its name and range again.
  const journal = state.editJournal
  attachVisualUndoToLastStep(
    runtime,
    {
      undo: () => {
        removeTableAdd(journal, op.sheetId, name)
      },
      redo: () => {
        if (!journal.tableAdds.some((table) => table.name.toLowerCase() === name.toLowerCase())) {
          recordTableAdd(journal, entry)
        }
      },
    },
    before,
  )
}

/**
 * Runs a table row/column edit and attaches one undo step to the grid's that puts the
 * session table's save entry (bounds and column names) back as it was (sheets-agent.md, Undo).
 */
function withTableEntryUndo(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  tableName: string,
  edit: () => void,
): void {
  const journal = state.editJournal
  const find = () =>
    journal.tableAdds.find(
      (table) => table.sheetId === sheetId && table.name.toLowerCase() === tableName.toLowerCase(),
    )
  const prior = structuredClone(find())
  const top = topUndoElement(runtime)
  edit()
  const after = structuredClone(find())
  const put = (entry: typeof prior) => () => {
    if (entry) updateTableAdd(journal, sheetId, tableName, structuredClone(entry))
  }
  attachVisualUndoToLastStep(runtime, { undo: put(prior), redo: put(after) }, top)
}

/**
 * AI delete_table: drops a session-added table from the save and from the grid (its
 * cells stay), as one undo step. Tables from the file are refused (the save cannot
 * remove them).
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
  const top = topUndoElement(runtime)
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const live = workbook?.getTableInfoByName?.(entry.name)
  // not awaited: the table is gone already, and the rest belongs to the same write
  if (live) void workbook?.getSheetBySheetId(op.sheetId)?.removeTable(live.id)
  removeTableAdd(journal, op.sheetId, entry.name)
  attachVisualUndoToLastStep(
    runtime,
    {
      undo: () => {
        if (!journal.tableAdds.includes(entry)) recordTableAdd(journal, entry)
      },
      redo: () => {
        removeTableAdd(journal, op.sheetId, entry.name)
      },
    },
    top,
  )
}

/// AI add_table_row: inserts one or more rows into a session-added table.
/// The row index is 1-based within the data region (header = row 0).
export function applyAiTableRowAdd(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  op: AddTableRowOperation,
): void {
  const tableEntry = state.editJournal.tableAdds.find(
    (t) => t.sheetId === op.sheetId && t.name.toLowerCase() === op.tableName.toLowerCase(),
  )
  if (!tableEntry) throw new Error(`Table "${op.tableName}" not found in session journal.`)
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(op.sheetId)
  if (!worksheet) throw new Error(`Unknown sheet: ${op.sheetId}`)
  const edit = tableRowsInsert(tableEntry.area, op.row, op.count ?? 1)
  withTableEntryUndo(runtime, state, op.sheetId, op.tableName, () => {
    worksheet.insertRowsBefore(edit.index, edit.count)
    updateTableAdd(state.editJournal, op.sheetId, op.tableName, { area: edit.area })
  })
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
  withTableEntryUndo(runtime, state, op.sheetId, op.tableName, () => {
    worksheet.deleteRows(edit.index, edit.count)
    updateTableAdd(state.editJournal, op.sheetId, op.tableName, { area: edit.area })
  })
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
  withTableEntryUndo(runtime, state, op.sheetId, op.tableName, () => {
    worksheet.deleteColumns(edit.index, edit.count)
    updateTableAdd(state.editJournal, op.sheetId, op.tableName, {
      area: edit.area,
      columnNames: newCols,
    })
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
  withTableEntryUndo(runtime, state, op.sheetId, op.tableName, () => {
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
  })
}

/// Width-independent pivot source read. getValues() goes through the view
/// interceptors, which clip numbers to the column width (#### fill,
/// budget-limited General) — lies that must not become pivot labels,
/// aggregates, saved sharedItems, or recompute keys (a date column displayed
/// as #### broke timeline binding and slicer recompute). Re-format raw
/// values through each cell's own pattern instead; General numbers stay
/// numeric.
export function readPivotSourceGrid(
  range: {
    getRawValues(): unknown[][]
    getNumberFormats(): string[][]
    getFormulas(): string[][]
  },
  date1904: boolean,
  valueFields: readonly string[] = [],
): (string | number | boolean | null)[][] {
  const rawValues = range.getRawValues() as (string | number | boolean | null)[][]
  const valueColumns = new Set(
    (rawValues[0] ?? []).flatMap((header, index) =>
      valueFields.includes(String(header ?? '').trim()) ? [index] : [],
    ),
  )
  const patterns = range.getNumberFormats()
  return rawValues.map((row, rowOffset) =>
    row.map((value, columnOffset) => {
      if (typeof value !== 'number') return value
      // Measures must remain numeric; currency display strings aggregate as blanks.
      if (rowOffset > 0 && valueColumns.has(columnOffset)) return value
      const pattern = patterns[rowOffset]?.[columnOffset] ?? ''
      if (pattern === '' || isDefaultFormat(pattern)) return value
      return formatForMeasure(pattern, value, date1904)
    }),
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
  const source = parseRange(op.sourceRange)
  const sourceRows = source.endRow - source.startRow + 1
  const sourceColumns = source.endColumn - source.startColumn + 1
  if (sourceRows < 2) throw new Error(t('appPivotSourceNeedsRows'))
  if (sourceRows > PIVOT_SOURCE_ROW_LIMIT) throw new Error(t('appPivotSourceRowLimit'))
  if (sourceColumns > PIVOT_SOURCE_COL_LIMIT) throw new Error(t('appPivotSourceColLimit'))

  const grid = readPivotSourceGrid(
    sourceSheet.getRange(source.startRow, source.startColumn, sourceRows, sourceColumns),
    state.file.date1904 === true,
    op.values.filter((value) => value.formula === undefined).map((value) => value.field),
  )
  let layout: PivotLayout
  try {
    layout = buildPivotLayout(grid, op, {
      subtotal: t('appPivotSubtotal'),
      grandTotal: 'Grand Total',
    })
  } catch (err) {
    if (err instanceof PivotLayoutError) {
      // a code without a key comes from an agent's op only, no dialog can cause it
      const key = Object.entries(LAYOUT_ERROR_KEYS).find(([code]) => code === err.code)?.[1]
      throw new Error(key ? t(key, err.params) : err.message, { cause: err })
    }
    throw err
  }
  const { matrix, width, height } = layout

  const anchor = parseAddress(op.targetCell)
  const location = pivotOutputArea(anchor, layout)
  if (targetSheetId === op.sheetId && areasOverlap(location, source)) {
    throw new Error(t('appPivotOverlapSource'))
  }
  const targetMeta = state.file.sheets.find((sheet) => sheet.id === targetSheetId)
  for (const existing of targetMeta?.pivotRanges ?? []) {
    // When editing itself, overlapping the old output area is expected.
    if (
      relayout &&
      existing.startRow === relayout.oldBounds.startRow &&
      existing.startColumn === relayout.oldBounds.startColumn &&
      existing.endRow === relayout.oldBounds.endRow &&
      existing.endColumn === relayout.oldBounds.endColumn
    ) {
      continue
    }
    if (areasOverlap(location, existing)) throw new Error(t('appPivotOverlapExisting'))
  }
  for (const pivot of state.editJournal.pivotAdds) {
    if (pivot.sheetId !== targetSheetId) continue
    if (areasOverlap(location, pivot.location)) {
      throw new Error(t('appPivotOverlapSession', { name: pivot.name }))
    }
  }

  // When editing an existing pivot, name is just a placeholder — the saver
  // keeps the original name from the file.
  const name = relayout ? 'PivotEdit' : (op.name ?? nextSessionPivotName(state.editJournal))
  if (
    !relayout &&
    state.editJournal.pivotAdds.some((pivot) => pivot.name.toLowerCase() === name.toLowerCase())
  ) {
    throw new Error(t('appPivotNameUsed', { name }))
  }

  if (relayout) {
    const old = relayout.oldBounds
    // Grown parts must be empty (same criteria as refresh growth); shrunken
    // parts are cleared via the union write.
    const assertEmpty = (row: number, column: number, rows: number, columns: number): void => {
      if (rows <= 0 || columns <= 0) return
      const values = targetSheet.getRange(row, column, rows, columns).getValues() as (
        string | number | boolean | null | undefined
      )[][]
      if (
        values.some((line) =>
          line.some((value) => value !== null && value !== undefined && value !== ''),
        )
      ) {
        throw new Error(t('appPivotRelayoutOverlap'))
      }
    }
    assertEmpty(old.endRow + 1, old.startColumn, location.endRow - old.endRow, width)
    assertEmpty(
      old.startRow,
      old.endColumn + 1,
      Math.min(old.endRow, location.endRow) - old.startRow + 1,
      location.endColumn - old.endColumn,
    )
    const totalRows = Math.max(height, old.endRow - old.startRow + 1)
    const totalColumns = Math.max(width, old.endColumn - old.startColumn + 1)
    const padded = Array.from({ length: totalRows }, (_, rowIndex) => {
      const row = matrix[rowIndex] ?? []
      return Array.from({ length: totalColumns }, (_, colIndex) => row[colIndex] ?? null)
    })
    targetSheet
      .getRange(anchor.row, anchor.column, totalRows, totalColumns)
      .setValues(
        padded as unknown as Parameters<ReturnType<UniverWorksheet['getRange']>['setValues']>[0],
      )
  } else {
    targetSheet
      .getRange(anchor.row, anchor.column, height, width)
      .setValues(
        matrix as unknown as Parameters<ReturnType<UniverWorksheet['getRange']>['setValues']>[0],
      )
  }

  // a value's numFmt covers its data rows and grand total, as Excel formats them
  const dataHeight = height - layout.headerRows
  for (const { columnOffset, format } of layout.numberFormats) {
    if (dataHeight <= 0) break
    const colIdx = anchor.column + columnOffset
    const startR = anchor.row + layout.headerRows
    const rangeStr = `${columnLabel(colIdx)}${startR + 1}:${columnLabel(colIdx)}${startR + dataHeight}`
    applyFormatPatchToRange(targetSheet.getRange(rangeStr), { numberFormat: format })
  }

  const additionPayload: Parameters<typeof recordPivotAdd>[1] = {
    sheetId: targetSheetId,
    sourceSheetId: op.sheetId,
    sourceArea: {
      startRow: source.startRow,
      startColumn: source.startColumn,
      endRow: source.endRow,
      endColumn: source.endColumn,
    },
    location,
    name,
    ...layout.definition,
  }
  if (relayout) {
    const newOutputRef =
      `${columnLabel(location.startColumn)}${location.startRow + 1}` +
      `:${columnLabel(location.endColumn)}${location.endRow + 1}`
    recordPivotCacheRefresh(state.editJournal, relayout.cachePath)
    recordPivotRefreshUpdate(
      state.editJournal,
      relayout.cachePath,
      targetSheetId,
      newOutputRef,
      additionPayload,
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

export function pivotConfigToOpParts(
  config: OoXmlPivotConfig,
  fields: readonly PivotField[],
):
  | string
  | Pick<AddPivotOperation, 'rowFields' | 'columnField' | 'groupings' | 'filters' | 'values'> {
  // Multi-level rows: mapped to field captions in the dialog's order (outer
  // first).
  const rowFieldLabels: string[] = []
  for (const rowFieldIndex of config.rowFieldIndices) {
    const label = fields[rowFieldIndex]?.label
    if (!label) return t('appInvalidRowField')
    rowFieldLabels.push(label)
  }
  if (rowFieldLabels.length === 0) return t('appNeedRowField')
  // Multi-level columns: mapped to field captions in the dialog's order (outer
  // first); empty array = no column dimension.
  const columnFieldLabels: string[] = []
  for (const colFieldIndex of config.colFieldIndices) {
    const label = fields[colFieldIndex]?.label
    if (!label) return t('appInvalidColumnField')
    columnFieldLabels.push(label)
  }
  // Grouping modes: field index → field caption (DSL groupings reference
  // fields by caption).
  const groupingEntries: NonNullable<AddPivotOperation['groupings']> = []
  for (const { fieldIndex: groupedField, rule } of config.groupings) {
    const label = fields[groupedField]?.label
    if (!label) return t('appInvalidGroupField')
    groupingEntries.push(
      rule.kind === 'date'
        ? { kind: 'date', field: label, dateUnit: rule.dateUnit }
        : { kind: 'range', field: label, rangeStep: rule.rangeStep },
    )
  }
  // Filters: label filters by field caption; value filters apply to the
  // level-1 row field.
  const filterOps: NonNullable<AddPivotOperation['filters']> = []
  for (const { fieldIndex: filteredField, rule } of config.labelFilters) {
    const label = fields[filteredField]?.label
    if (!label) return t('appInvalidLabelFilterField')
    filterOps.push({ kind: 'label', field: label, op: rule.op, value: rule.value.trim() })
  }
  for (const { valueIndex, rule } of config.valueFilters) {
    filterOps.push({
      kind: 'value',
      field: rowFieldLabels[0]!,
      valueIndex,
      op: rule.op,
      ...(rule.count !== undefined ? { count: rule.count } : {}),
      ...(rule.from !== undefined ? { from: rule.from } : {}),
      ...(rule.to !== undefined ? { to: rule.to } : {}),
    })
  }
  let valueFields: AddPivotOperation['values']
  try {
    valueFields = config.values.map((v) => {
      // Calculated fields: field is the new field name, aggregation fixed to
      // sum, formula passed to the DSL verbatim.
      if (v.formula !== undefined) {
        return {
          field: (v.calcName ?? '').trim(),
          agg: 'sum' as const,
          formula: v.formula.trim(),
          ...(v.showDataAs !== undefined ? { showDataAs: v.showDataAs } : {}),
        }
      }
      const label = fields[v.fieldIndex]?.label
      if (!label) throw new Error(t('appInvalidValueFieldIndex', { index: v.fieldIndex }))
      return {
        field: label,
        agg: v.agg,
        ...(v.showDataAs !== undefined ? { showDataAs: v.showDataAs } : {}),
        ...(v.numFmt !== undefined ? { numFmt: v.numFmt } : {}),
      }
    })
  } catch (error) {
    return error instanceof Error ? error.message : t('appInvalidValueField')
  }
  return {
    rowFields: rowFieldLabels,
    ...(columnFieldLabels.length > 0 ? { columnField: columnFieldLabels } : {}),
    ...(groupingEntries.length > 0 ? { groupings: groupingEntries } : {}),
    ...(filterOps.length > 0 ? { filters: filterOps } : {}),
    values: valueFields,
  }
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
  const editSeries =
    (chart: string) =>
    <T extends { valuesRef?: string | undefined; categoriesRef?: string | undefined }>(
      entry: T,
      at: number,
    ): T => {
      const next = { ...entry }
      for (const field of ['valuesRef', 'categoriesRef'] as const) {
        const ref = entry[field]
        if (ref !== undefined) next[field] = change(ref, `${chart}:${at}:${field}`)
      }
      return next
    }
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

function pivotMemberCaption(definition: PivotDefinition, field: number, member: number): string {
  const item = definition.fieldItems[field]?.[member]
  if (!item || item.x === null) return ''
  return String(definition.fields[field]?.sharedItems[item.x] ?? '')
}

function pivotColLineLabel(
  definition: PivotDefinition,
  line: PivotDefinition['colLines'][number],
): string {
  if (line.t === 'grand') return 'Grand Total'
  if (line.t === 'blank') return ''
  const levels = line.t === 'data' ? definition.colFields.length : line.depth
  const parts: string[] = []
  for (let level = 0; level < levels; level += 1) {
    const field = definition.colFields[level]
    const member = line.members[level]
    if (field === undefined || member === null || member === undefined) continue
    parts.push(
      field === -2
        ? (definition.dataFields[member]?.name ?? '')
        : pivotMemberCaption(definition, field, member),
    )
  }
  if (line.t === 'default') parts.push(t('appPivotSubtotal'))
  // Without column dimensions, the single data column's caption is the
  // data-field name.
  if (parts.length === 0) return definition.dataFields[line.dataField]?.name ?? ''
  return parts.join(' ')
}

export function applyGrownPivotOutput(
  target: UniverWorksheet,
  grown: PivotDefinition,
  data: readonly (readonly (number | null)[])[],
  oldBounds: { startRow: number; startColumn: number; endRow: number; endColumn: number },
): string {
  const labelCols = Math.max(1, grown.rowFields.length)
  if (grown.firstDataRow !== 1 || grown.firstDataCol !== labelCols) {
    throw new Error(t('appPivotGrowUnsupported'))
  }
  const width = labelCols + (data[0]?.length ?? 0)
  const height = 1 + data.length

  // Newly occupied areas (the downward/rightward growth) must be empty to
  // avoid overwriting user content.
  const assertAreaEmpty = (row: number, column: number, rows: number, columns: number): void => {
    if (rows <= 0 || columns <= 0) return
    const values = target.getRange(row, column, rows, columns).getValues() as (
      string | number | boolean | null | undefined
    )[][]
    if (
      values.some((line) =>
        line.some((value) => value !== null && value !== undefined && value !== ''),
      )
    ) {
      throw new Error(t('appPivotGrowConflict'))
    }
  }
  const newEndRow = oldBounds.startRow + height - 1
  const newEndColumn = oldBounds.startColumn + width - 1
  assertAreaEmpty(oldBounds.endRow + 1, oldBounds.startColumn, newEndRow - oldBounds.endRow, width)
  assertAreaEmpty(
    oldBounds.startRow,
    oldBounds.endColumn + 1,
    Math.min(oldBounds.endRow, newEndRow) - oldBounds.startRow + 1,
    newEndColumn - oldBounds.endColumn,
  )

  // Header row: row-field names + each column line's caption.
  const headerRow: (string | number | null)[] = [
    ...(grown.rowFields.length === 0
      ? ['']
      : grown.rowFields.map((field) =>
          field === -2 ? 'Values' : (grown.fields[field]?.name ?? ''),
        )),
    ...grown.colLines.map((line) => pivotColLineLabel(grown, line)),
  ]

  // Row labels: data rows match the baked form (prefix members equal to the
  // previous data row stay blank), subtotal rows write the subtotal label at
  // their depth, and the grand-total row writes "Grand Total" in column 1.
  const block: (string | number | null)[][] = [headerRow]
  let previousMembers: readonly (number | null)[] | null = null
  grown.rowLines.forEach((line, index) => {
    const labels: (string | null)[] = new Array(labelCols).fill(null)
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
            : pivotMemberCaption(grown, field, member)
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
            : pivotMemberCaption(grown, field, member)
      }
      previousMembers = line.members
    }
    block.push([...labels, ...(data[index] ?? [])])
  })

  // The write area is the union of old and new: when the layout shrinks, the
  // old area's extra rows/columns are cleared too.
  const totalRows = Math.max(height, oldBounds.endRow - oldBounds.startRow + 1)
  const totalColumns = Math.max(width, oldBounds.endColumn - oldBounds.startColumn + 1)
  const padded = Array.from({ length: totalRows }, (_, rowIndex) => {
    const row = block[rowIndex] ?? []
    return Array.from({ length: totalColumns }, (_, colIndex) => row[colIndex] ?? null)
  })
  target
    .getRange(oldBounds.startRow, oldBounds.startColumn, totalRows, totalColumns)
    .setValues(
      padded as unknown as Parameters<ReturnType<UniverWorksheet['getRange']>['setValues']>[0],
    )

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
export function nextSheetName(taken: readonly string[]): string {
  const lower = new Set(taken.map((name) => name.toLowerCase()))
  for (let n = 1; ; n += 1) {
    const candidate = `Sheet${n}`
    if (!lower.has(candidate.toLowerCase())) return candidate
  }
}
