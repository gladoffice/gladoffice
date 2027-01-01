// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The gates the grid's own listeners and dialogs ask as well as the planner. Apart from
 *  plan-operations/gates.ts, which loads on use: this module is in the first open. */
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { MAX_ENTRY_BYTES } from '@gladoffice/xlsx-wasm'
import { Rectangle } from '@univerjs/core'
import { MAX_PATCH_ENTRY_BYTES } from '../shared/desktop-api'
import type { StringKey } from './i18n/locale'
import { pivotTaken, splitsPivot } from '@gladoffice/xlsx-gateway/glad/pivot-place'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { Area } from '@gladoffice/xlsx-gateway/glad/move-references'
import { takesSource } from '@gladoffice/xlsx-gateway/glad/pivot-fields'
import { pivotAreas, pivotDefinition, pivotsReading, sheetPivots } from './sheet-pivots'
import { tablesOn } from './table-references'
import {
  isWholeInGrid,
  type LazyWorkbookState,
  pivotSourceSheetName,
  type UniverRuntime,
} from './univer-state'
import { filterModelOf } from './univer-sync/grid-filters'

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

/** The save writes a worksheet past the engine's part limit by its changed rows alone, so what moves its
 *  cells or merges them is refused when asked for, not after the work is done (spreadsheet.md, Rows and
 *  columns in a worksheet over 64 MiB). A text file is saved from the grid and has no such limit. */
export function largeSheetFailure(state: LazyWorkbookState, sheetId: string): GateFailure | null {
  const sheet = state.file.sheets.find(({ id }) => id === sheetId)
  if ((sheet?.sourceXmlBytes ?? 0) <= MAX_ENTRY_BYTES) return null
  if (/\.(csv|tsv|json)$/i.test(state.file.name)) return null
  return {
    reason:
      `Sheet "${sheet!.name}" is too large to save after rows, columns or cells are inserted, deleted, ` +
      'moved, sorted or merged. Cell values, formulas and formats can be written; put a rearranged copy ' +
      'of the data on another sheet.',
    messageKey: 'appSheetTooLargeForLines',
  }
}

export function wholeGridFailure(op: string): GateFailure {
  return {
    reason:
      `${op} needs the whole workbook loaded — retry after loading completes. Over 50,000 cells the user ` +
      'starts that with "Load all", which Sort and Filter on the Data tab offer, and the file must hold ' +
      'no formulas; over 250,000 cells it cannot be done.',
    messageKey: 'appFullLoadFilterTitle',
  }
}

/** `op` is an op's name or the grid's command: what a PivotTable reads follows whole rows and columns
 *  alone (movePivotSources). */
export function pivotSourceFailure(
  state: LazyWorkbookState,
  sheetId: string,
  op: string,
  lines: readonly Lines[] = [],
): GateFailure | null {
  const source = pivotSourceSheetName(state, sheetId)
  if (source === null) return null
  const takes = (area: Area) =>
    /(remove|delete).(row|col)/.test(op) &&
    lines.some(({ axis, at, count }) => takesSource(area, axis, at, Math.abs(count)))
  if (
    /^(sheet\.command\.)?((insert|remove|delete).cells|subtotal$)/.test(op) ||
    pivotsReading(state, sheetId).some(({ area }) => takes(area))
  )
    return {
      reason:
        `A PivotTable reads its source data from "${source}": its header row, one row of data and ` +
        'one column must stay, and no cells or subtotals go in. Insert or delete whole rows and columns, or work on a copy of the data on another sheet.',
      messageKey: 'appPivotSourceStays',
    }
  return null
}

export function pivotSheetFailure(
  state: LazyWorkbookState,
  sheetId: string,
  lines?: readonly Lines[],
): GateFailure | null {
  const blocked = lines
    ? sheetPivots(state, sheetId).some(({ path, outputRef }) => {
        const definition = pivotDefinition(state, path)
        // Unread, it may have report filters above its output.
        if (!definition) return true
        const block = pivotTaken(parseRange(outputRef), definition.pageFields.length)
        return lines.some(({ axis, at, count }) => splitsPivot(block, axis, at, count))
      })
    : pivotAreas(state, sheetId).length > 0
  if (blocked) {
    const name = state.file.sheets.find((sheet) => sheet.id === sheetId)?.name ?? sheetId
    return {
      reason: `Sheet "${name}" contains a PivotTable. Insert or delete whole lines outside its output and report filters.`,
      messageKey: 'appPivotSheetNoStructural',
    }
  }
  return null
}

/** Rows or columns that lie together, the first counted from 0. */
interface Lines {
  readonly axis: 'row' | 'column'
  readonly at: number
  readonly count: number
}

/** Deleting these lines would leave a table of the file without its header or totals row, its data or
 *  its columns, which the save refuses. One made in this session is dissolved instead. */
export function tableLinesFailure(
  state: LazyWorkbookState,
  sheetId: string,
  lines: readonly Lines[],
): GateFailure | null {
  const deleted = (axis: Lines['axis'], first: number, last: number) =>
    lines
      .filter((line) => line.axis === axis)
      .map(({ at, count }) => Math.min(last, at + count - 1) - Math.max(first, at) + 1)
      .reduce((sum, overlap) => sum + Math.max(0, overlap), 0)
  for (const { name, area, headers, totals, isNew } of tablesOn(state, sheetId)) {
    if (isNew || !area) continue
    const { startRow, endRow, startColumn, endColumn } = area
    const [first, last] = [startRow + headers, endRow - totals]
    if (
      deleted('row', startRow, first - 1) > 0 ||
      (first <= last && deleted('row', first, last) === last - first + 1) ||
      deleted('column', startColumn, endColumn) === endColumn - startColumn + 1
    )
      return {
        reason:
          `Table "${name}" would lose its header row, all its rows of data or all its columns, ` +
          'which cannot be saved. Leave these, or clear the cells instead.',
        messageKey: 'appTableNeedsRows',
      }
    if (deleted('row', last + 1, endRow) > 0)
      return {
        reason: `Deleting the totals row of table "${name}" cannot be saved. Leave that row.`,
        messageKey: 'appTableTotalsRow',
      }
  }
  return null
}

export function structuralFailure(
  state: LazyWorkbookState,
  sheetId: string,
  id: string,
  lines: readonly Lines[],
): GateFailure | null {
  const deleting = id.includes('remove-')
  const shifts = id.endsWith('merge')
    ? undefined
    : deleting
      ? lines.map((line) => ({ ...line, count: -line.count }))
      : lines
  return (
    largeSheetFailure(state, sheetId) ??
    pivotSheetFailure(state, sheetId, shifts) ??
    pivotSourceFailure(state, sheetId, id, lines) ??
    (deleting ? tableLinesFailure(state, sheetId, lines) : null)
  )
}

/** What lazyGateFailure says of a subtotal. */
export const subtotalFailure = (state: LazyWorkbookState, sheetId: string): GateFailure | null =>
  (state.editJournal.sheets.added.has(sheetId)
    ? null
    : sheetPartFailure(state, sheetId, 'subtotal')) ??
  largeSheetFailure(state, sheetId) ??
  (isWholeInGrid(state, sheetId) ? null : wholeGridFailure('subtotal')) ??
  pivotSourceFailure(state, sheetId, 'subtotal') ??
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
  const table = tablesOn(state, sheetId).find(
    ({ area, headers }) =>
      area &&
      bounds.startRow <= area.endRow &&
      bounds.endRow >= area.startRow &&
      bounds.startColumn <= area.endColumn &&
      bounds.endColumn >= area.startColumn &&
      !(reachingBeyond && headers > 0 && Rectangle.contains(area, bounds)),
  )
  return table ? table.name || '(unnamed)' : null
}

/// Where a filter laid on `range` goes: inside a table over that whole table without its totals, as
/// the save writes it. A new range, as the grid's selection may hold the given one.
export function filterAreaFor(state: LazyWorkbookState, sheetId: string, range: RangeBounds) {
  const first = { ...range, endRow: range.startRow }
  const table = tablesOn(state, sheetId).find(
    (one) => one.area && Rectangle.contains(one.area, first),
  )
  return table && { ...table.area!, endRow: table.area!.endRow - table.totals }
}

/// Univer spreads a filter over what is written just below it, also as the file loads: the filter of
/// a table ends where the table's rows do. Univer moves it with rows itself, but leaves out
/// those that an Undo brings back or a move puts at its end.
export function holdTableFilter(
  runtime: UniverRuntime,
  { current: state }: { current: LazyWorkbookState | null },
  { params }: { params?: object },
): void {
  const { subUnitId: sheetId = '' } = (params ?? {}) as { subUnitId?: string }
  const model = state && filterModelOf(runtime, sheetId)
  const endRow = model && filterAreaFor(state, sheetId, model.getRange())?.endRow
  if (endRow && endRow !== model.getRange().endRow) model.setRange({ ...model.getRange(), endRow })
}
