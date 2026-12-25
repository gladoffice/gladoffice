// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The streamed-workbook gates, table overlap and pivot-edit targets the planner and the executor check (plan-operations.ts). */
import {
  parseRange,
  type RangeBounds,
  parseAddress,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import type {
  WorkbookOperation,
  PrimitiveOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import {
  shiftCellArea,
  StructuralShiftError,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { Rectangle } from '@univerjs/core'
import { SheetsFilterService } from '@univerjs/sheets-filter'
import { MAX_PATCH_ENTRY_BYTES } from '../../shared/desktop-api'
import { type StringKey, t } from '../i18n/locale'
import { type PivotEditContext, findPivotAt, pivotEditTarget } from '../pivot-actions'
import { pivotAreas } from '../sheet-pivots'
import {
  isWholeInGrid,
  type LazyWorkbookState,
  pivotSourceSheetName,
  type UniverRuntime,
} from '../univer-state'

/** A find_replace over cells an earlier op in the batch writes. Its per-cell
 * expansion reads the grid before the batch, so it would overwrite that
 * write with a replace of the old text. */
export function findReplaceAfterWriteError(
  operations: readonly WorkbookOperation[],
): string | null {
  const written: { sheetId: string; bounds: RangeBounds; op: string }[] = []
  for (const op of operations) {
    if (op.op === 'find_replace') {
      const range = parseRange(op.range)
      const earlier = written.find(
        (entry) =>
          entry.sheetId === op.sheetId &&
          entry.bounds.startRow <= range.endRow &&
          entry.bounds.endRow >= range.startRow &&
          entry.bounds.startColumn <= range.endColumn &&
          entry.bounds.endColumn >= range.startColumn,
      )
      if (earlier) {
        return (
          `find_replace on ${op.range} overlaps cells an earlier ${earlier.op} in this batch ` +
          'writes; it would replace in their old text and undo that write. Put both changes in ' +
          'one find_replace or propose it in a separate batch after this one.'
        )
      }
      written.push({ sheetId: op.sheetId, bounds: range, op: op.op })
    } else if (op.op === 'set_cell' || op.op === 'set_formula' || op.op === 'clear_cell') {
      written.push({ sheetId: op.sheetId, bounds: parseRange(op.address), op: op.op })
    } else if (op.op === 'set_range' && (op.range ?? op.start)) {
      const anchor = parseRange((op.range ?? op.start) as string)
      written.push({
        sheetId: op.sheetId,
        bounds: {
          startRow: anchor.startRow,
          endRow: anchor.startRow + op.values.length - 1,
          startColumn: anchor.startColumn,
          endColumn: anchor.startColumn + (op.values[0]?.length ?? 1) - 1,
        },
        op: op.op,
      })
    }
  }
  return null
}

/** Ops that shift cells, which the save refuses on a file pivot's source sheet. */
const PIVOT_SOURCE_SHIFT_OPS = new Set([
  'insert_rows',
  'delete_rows',
  'insert_cols',
  'delete_cols',
  'insert_cells',
  'delete_cells',
  'subtotal',
])

const PIVOT_GATED_OPS = new Set([
  'insert_rows',
  'delete_rows',
  'insert_cols',
  'delete_cols',
  'merge_cells',
  'unmerge_cells',
  'subtotal',
])
const FILTER_GATED_OPS = new Set(['set_filter', 'clear_filter', 'set_filter_criteria'])
/// Ops that only rewrite workbook.xml, never the sheet's own part.
const SHEET_PART_EXEMPT_OPS = new Set([
  'rename_sheet',
  'move_sheet',
  'set_sheet_hidden',
  'delete_sheet',
])

/** Mirrors the BeforeCommandExecute gates (App.tsx) that silently cancel the
 * facade commands these ops dispatch: checked at propose time and re-checked
 * at apply time so a gated op fails with a model-facing error instead of the
 * tool reporting success on a cancelled command. */
/** A gate refusal: the model-facing reason plus, where the ribbon shows the
 * same refusal today, its localized status-bar string. */
interface GateFailure {
  readonly reason: string
  readonly messageKey?: StringKey
}

export function lazyGateError(
  state: LazyWorkbookState,
  operation: WorkbookOperation | PrimitiveOperation,
): string | null {
  return lazyGateFailure(state, operation)?.reason ?? null
}

export function lazyGateFailure(
  state: LazyWorkbookState,
  operation: WorkbookOperation | PrimitiveOperation,
): GateFailure | null {
  const sheetId =
    'sheetId' in operation && typeof operation.sheetId === 'string' ? operation.sheetId : undefined
  if (sheetId === undefined) return null
  const isAddedSheet = state.editJournal.sheets.added.has(sheetId)
  // Ops that write inside the worksheet part are unsavable when its XML is
  // above the gateway patch cap; fail here so Apply never succeeds against
  // a save that must fail. Workbook-level ops (rename/move/hide/delete a
  // sheet) only rewrite workbook.xml and stay allowed. add_pivot reads
  // `sheetId` and bakes its output onto `targetSheetId` — gate that one on
  // the write target.
  const writeSheetId = operation.op === 'add_pivot' ? (operation.targetSheetId ?? sheetId) : sheetId
  if (
    !state.editJournal.sheets.added.has(writeSheetId) &&
    !SHEET_PART_EXEMPT_OPS.has(operation.op)
  ) {
    const sheetMeta = state.file.sheets.find((sheet) => sheet.id === writeSheetId)
    if (sheetMeta?.chartSheet) {
      return {
        reason:
          operation.op === 'duplicate_sheet'
            ? `Sheet "${sheetMeta.name}" is a chart sheet and cannot be duplicated. Duplicate its source worksheet instead.`
            : `Sheet "${sheetMeta.name}" is a chart sheet and has no editable cells. Write to a worksheet instead.`,
        messageKey:
          operation.op === 'duplicate_sheet' ? 'appChartSheetNoDuplicate' : 'appChartSheetNoEdit',
      }
    }
    if (sheetMeta !== undefined && (sheetMeta.sourceXmlBytes ?? 0) > MAX_PATCH_ENTRY_BYTES) {
      return {
        reason:
          `Sheet "${sheetMeta.name}" is read-only this session: its worksheet XML is ` +
          `${Math.round((sheetMeta.sourceXmlBytes ?? 0) / 1024 / 1024)}MB uncompressed, above the ` +
          `${Math.round(MAX_PATCH_ENTRY_BYTES / 1024 / 1024)}MB save limit, so edits there can never be saved. ` +
          'Write results to another sheet instead — copy_range (with filterColumn/filterValues to ' +
          'extract rows) and aggregate_range both read it fine.',
      }
    }
  }
  // The App's BeforeCommandExecute gate on Text to Columns and the range
  // shifts: content rewrites need every row in the grid, with live formulas.
  // In value mode file formulas live outside the grid, so a sort would
  // write them back as constants.
  if (
    (operation.op === 'sort_range' ||
      operation.op === 'text_to_columns' ||
      operation.op === 'insert_cells' ||
      operation.op === 'delete_cells' ||
      operation.op === 'subtotal' ||
      operation.op === 'goal_seek') &&
    !isWholeInGrid(state, sheetId)
  ) {
    return {
      reason: `${operation.op} needs the whole workbook loaded with live formulas — retry after loading completes; a workbook too large to load fully cannot do this.`,
      messageKey: 'appNeedFullLoadSort',
    }
  }
  if (
    (operation.op === 'insert_cells' || operation.op === 'delete_cells') &&
    pivotAreas(state, sheetId).length > 0
  ) {
    return {
      reason: `${operation.op} is blocked on a sheet with a PivotTable: shifting cells would desync the pivot output.`,
      messageKey: 'appPivotSheetNoMove',
    }
  }
  if (PIVOT_SOURCE_SHIFT_OPS.has(operation.op)) {
    const source = pivotSourceSheetName(state, sheetId)
    if (source !== null)
      return {
        reason:
          `A PivotTable reads its source data from "${source}" — inserting or deleting rows, ` +
          'columns or cells there cannot be saved. Change the values in place, or work on a copy of the data on another sheet.',
        messageKey: 'appPivotSourceNoStructural',
      }
  }
  if (PIVOT_GATED_OPS.has(operation.op)) {
    if (pivotAreas(state, sheetId).length > 0) {
      const name = state.file.sheets.find((sheet) => sheet.id === sheetId)?.name ?? sheetId
      return {
        reason:
          `Sheet "${name}" contains a PivotTable — row/column inserts, deletions, and merges ` +
          'are blocked there because a shift would desync the baked pivot output. ' +
          'Make the change on a sheet without pivot tables.',
        messageKey: 'appPivotSheetNoStructural',
      }
    }
    if (operation.op === 'merge_cells') {
      // The save gateway refuses this (shiftTablePart); fail before the merge
      // is journaled, or every later edit is held hostage by an unsavable one.
      const table = tableOverlapping(state, sheetId, parseRange(operation.range))
      if (table !== null) {
        return {
          reason:
            `Merging cells over table "${table}" is not supported. ` +
            'Merge outside the table range, or convert the table to a plain range first.',
          messageKey: 'appMergeOverTable',
        }
      }
    }
    return null
  }
  if (FILTER_GATED_OPS.has(operation.op)) {
    if (!isWholeInGrid(state, sheetId)) {
      return state.formulaMode
        ? {
            reason:
              'Filter changes need the workbook fully loaded — it is still loading; retry after loading completes.',
            messageKey: 'appFullLoadRunning',
          }
        : {
            reason:
              'Filter changes need the fully-loaded mode — this workbook is too large and streams partially, so filters cannot be edited.',
          }
    }
    if (
      operation.op !== 'set_filter_criteria' &&
      state.filterOrigins.get(sheetId)?.origin === 'table'
    ) {
      return {
        reason:
          "This sheet's auto-filter belongs to a table and stays on it — only its criteria can be set.",
        messageKey: 'appTableFilterNoEdit',
      }
    }
    // A table keeps its own filter; the save refuses a sheet auto-filter over
    // one. Re-checked per op at apply time, so a table earlier in the batch counts.
    if (operation.op === 'set_filter') {
      const table = tableOverlapping(state, sheetId, parseRange(operation.range))
      if (table !== null) {
        return {
          reason:
            `The range overlaps table "${table}", which has its own filter — a sheet auto-filter ` +
            'cannot overlap a table. Filter a range outside the table.',
        }
      }
    }
    return null
  }
  // Same data-dependency gate as the ribbon's Remove Duplicates: partially
  // streamed rows would dedupe against data that is not in the grid.
  if (operation.op === 'remove_duplicates' && !isWholeInGrid(state, sheetId)) {
    return {
      reason:
        'Remove Duplicates needs the whole workbook loaded — retry after loading completes; a workbook too large to load fully cannot remove duplicates.',
      messageKey: 'appDedupeNeedsFullLoad',
    }
  }
  // while a smaller workbook loads, the copy waits
  if (operation.op === 'duplicate_sheet' && !isAddedSheet && !state.formulaMode) {
    return {
      reason:
        'Duplicating a sheet needs the fully-loaded mode — this workbook is too large and streams partially.',
      messageKey: 'appDuplicateNeedsFullLoad',
    }
  }
  const formats =
    operation.op === 'add_conditional_format' || operation.op === 'clear_conditional_formats'
  if (
    (formats || operation.op === 'set_data_validation') &&
    !isAddedSheet &&
    !(formats ? state.appliedCfSheets : state.appliedDvSheets).has(sheetId)
  ) {
    return {
      reason: `This sheet's ${formats ? 'conditional-format' : 'data-validation'} rules are still being indexed — retry after workbook indexing completes.`,
      messageKey: 'appSheetStillIndexing',
    }
  }
  return null
}

/// Name of the first table (file or added this session) whose range
/// intersects `bounds` on the sheet, or null; with `reachingBeyond` a table
/// that holds all of `bounds` does not count, if its header can carry the
/// filter. File tables move through the journaled structural ops by the same
/// rule shiftTablePart applies at save (not fileRangeToScreenRange, which
/// drops rows inserted inside the table); session-added tables are recorded in
/// current coordinates already.
export function tableOverlapping(
  state: LazyWorkbookState,
  sheetId: string,
  bounds: RangeBounds,
  reachingBeyond = false,
): string | null {
  const inside = (area: RangeBounds): boolean =>
    bounds.startRow >= area.startRow &&
    bounds.endRow <= area.endRow &&
    bounds.startColumn >= area.startColumn &&
    bounds.endColumn <= area.endColumn
  const overlaps = (area: RangeBounds, header = true): boolean =>
    bounds.startRow <= area.endRow &&
    bounds.endRow >= area.startRow &&
    bounds.startColumn <= area.endColumn &&
    bounds.endColumn >= area.startColumn &&
    !(reachingBeyond && header && inside(area))
  const sheetMeta = state.file.sheets.find((sheet) => sheet.id === sheetId)
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  for (const table of sheetMeta?.tables ?? []) {
    let area: RangeBounds | null
    try {
      area = shiftCellArea(table.range, ops)
    } catch (error) {
      // a torn table already dooms the save; refusing here keeps the gate honest
      if (error instanceof StructuralShiftError) return table.name ?? '(unnamed)'
      throw error
    }
    if (area !== null && overlaps(area, table.headerRowCount > 0)) return table.name ?? '(unnamed)'
  }
  for (const table of state.editJournal.tableAdds) {
    if (table.sheetId === sheetId && overlaps(table.area)) return table.name
  }
  return null
}

/// Where a filter laid on `range` goes: inside a file's table over that whole table without its
/// totals, as the save writes it. A new range, as the grid's selection may hold the given one.
export function filterAreaFor(state: LazyWorkbookState, sheetId: string, range: RangeBounds) {
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  const first = { ...range, endRow: range.startRow }
  for (const table of state.file.sheets.find(({ id }) => id === sheetId)?.tables ?? []) {
    const area = shiftCellArea(table.range, ops)
    if (area && Rectangle.contains(area, first))
      return { ...area, endRow: area.endRow - (table.totalsRowCount ?? 0) }
  }
}

/// Univer spreads a filter over what is written just below it, also as the file loads: the filter of
/// a file's table is cut back to where the table's rows end now. Univer moves it with rows itself.
export function holdTableFilter(
  { univer, univerAPI }: UniverRuntime,
  { current: state }: { current: LazyWorkbookState | null },
  { params }: { params?: object },
): void {
  const { subUnitId: sheetId = '' } = (params ?? {}) as { subUnitId?: string }
  const injector = univer.__getInjector()
  const unitId = univerAPI.getActiveWorkbook()?.getId()
  if (!state || !unitId || !injector.has(SheetsFilterService)) return
  const model = injector.get(SheetsFilterService).getFilterModel(unitId, sheetId)
  const endRow = model && filterAreaFor(state, sheetId, model.getRange())?.endRow
  if (endRow && endRow < model.getRange().endRow) model.setRange({ ...model.getRange(), endRow })
}

/** Model-facing reasons for the Edit PivotTable refusals. */
const PIVOT_EDIT_REFUSALS: Partial<Record<StringKey, string>> = {
  appPivotNoCacheDef: 'the pivot has no cache definition, so its layout cannot be rebuilt',
  appPivotDefNotLoadedSave:
    'the pivot definition is still loading or could not be read — retry shortly, or save and reopen',
  appPivotEditHasFeatures:
    'the pivot has report filters, calculated fields, groupings or filters, which editing would drop',
  appPivotEditValuesOnRows: 'the pivot shows its values on rows',
  appPivotEditAggUnsupported: 'the pivot uses a summary other than sum, count, average, max or min',
}

/** The pivot an edit_pivot op names and its edit context, or why it cannot be edited. */
export function editPivotTarget(
  state: LazyWorkbookState,
  runtime: UniverRuntime | null,
  op: { sheetId: string; cell: string },
): { context: PivotEditContext } | { error: string } {
  const cell = parseAddress(op.cell)
  const found = findPivotAt(state, op.sheetId, {
    startRow: cell.row,
    endRow: cell.row,
    startColumn: cell.column,
    endColumn: cell.column,
  })
  if (!found) return { error: `edit_pivot: ${op.cell} is not inside a pivot table on this sheet.` }
  const target = pivotEditTarget(state, runtime, found)
  if ('refusal' in target) {
    const reason =
      target.refusal === 'appPivotEditUnsupported'
        ? `the pivot uses features the editor cannot rebuild: ${target.params?.reasons ?? ''}`
        : target.refusal === 'appPivotSourceSheetNotFound'
          ? `its source sheet "${target.params?.name ?? ''}" is missing`
          : (PIVOT_EDIT_REFUSALS[target.refusal] ?? t(target.refusal))
    return { error: `edit_pivot: the pivot at ${op.cell} cannot be edited — ${reason}.` }
  }
  return { context: target.context }
}
