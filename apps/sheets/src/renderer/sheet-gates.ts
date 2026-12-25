// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The gates the grid's own listeners and dialogs ask as well as the planner. Apart from
 *  plan-operations/gates.ts, which loads on use: this module is in the first open. */
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { shiftCellArea } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { Rectangle } from '@univerjs/core'
import { SheetsFilterService } from '@univerjs/sheets-filter'
import { MAX_PATCH_ENTRY_BYTES } from '../shared/desktop-api'
import type { StringKey } from './i18n/locale'
import { pivotAreas } from './sheet-pivots'
import { tablesNow } from './table-references'
import {
  isWholeInGrid,
  type LazyWorkbookState,
  pivotSourceSheetName,
  type UniverRuntime,
} from './univer-state'

/** A gate refusal: the model-facing reason plus, where the ribbon shows the
 * same refusal today, its localized status-bar string. */
export interface GateFailure {
  readonly reason: string
  readonly messageKey?: StringKey
}

/** A chart sheet has no cells, and a sheet part above the patch cap can never be saved. */
export function sheetPartFailure(
  state: LazyWorkbookState,
  sheetId: string,
  op: string,
): GateFailure | null {
  const sheetMeta = state.file.sheets.find((sheet) => sheet.id === sheetId)
  if (sheetMeta?.chartSheet) {
    return {
      reason:
        op === 'duplicate_sheet'
          ? `Sheet "${sheetMeta.name}" is a chart sheet and cannot be duplicated. Duplicate its source worksheet instead.`
          : `Sheet "${sheetMeta.name}" is a chart sheet and has no editable cells. Write to a worksheet instead.`,
      messageKey: op === 'duplicate_sheet' ? 'appChartSheetNoDuplicate' : 'appChartSheetNoEdit',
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
  return null
}

export function wholeGridFailure(op: string): GateFailure {
  return {
    reason: `${op} needs the whole workbook loaded with live formulas — retry after loading completes; a workbook too large to load fully cannot do this.`,
    messageKey: 'appNeedFullLoadSort',
  }
}

export function pivotSourceFailure(state: LazyWorkbookState, sheetId: string): GateFailure | null {
  const source = pivotSourceSheetName(state, sheetId)
  if (source !== null)
    return {
      reason:
        `A PivotTable reads its source data from "${source}" — inserting or deleting rows, ` +
        'columns or cells there cannot be saved. Change the values in place, or work on a copy of the data on another sheet.',
      messageKey: 'appPivotSourceNoStructural',
    }
  return null
}

export function pivotSheetFailure(state: LazyWorkbookState, sheetId: string): GateFailure | null {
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
  return null
}

/** What lazyGateFailure says of a subtotal. */
export const subtotalFailure = (state: LazyWorkbookState, sheetId: string): GateFailure | null =>
  (state.editJournal.sheets.added.has(sheetId)
    ? null
    : sheetPartFailure(state, sheetId, 'subtotal')) ??
  (isWholeInGrid(state, sheetId) ? null : wholeGridFailure('subtotal')) ??
  pivotSourceFailure(state, sheetId) ??
  pivotSheetFailure(state, sheetId)

/// Name of the first table (file or added this session) whose range
/// intersects `bounds` on the sheet, or null; with `reachingBeyond` a table
/// that holds all of `bounds` does not count, if its header can carry the filter.
export function tableOverlapping(
  state: LazyWorkbookState,
  sheetId: string,
  bounds: RangeBounds,
  reachingBeyond = false,
): string | null {
  const table = tablesNow(state).find(
    ({ sheetId: on, area, headers }) =>
      on === sheetId &&
      area &&
      bounds.startRow <= area.endRow &&
      bounds.endRow >= area.startRow &&
      bounds.startColumn <= area.endColumn &&
      bounds.endColumn >= area.startColumn &&
      !(reachingBeyond && headers > 0 && Rectangle.contains(area, bounds)),
  )
  return table ? table.name || '(unnamed)' : null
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
