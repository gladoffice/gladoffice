// SPDX-License-Identifier: Apache-2.0
// The filters of a sheet and its tables, of which the grid holds one (docs/spec/editors/
// spreadsheet-screen.md, The filters of a sheet and its tables).
import { Rectangle, type Worksheet } from '@univerjs/core'
import { SetSelectionsOperation } from '@univerjs/sheets'
import { FilterModel, SheetsFilterService } from '@univerjs/sheets-filter'
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { shiftCellArea } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import type { SheetFilter } from '@gladoffice/sheets-core/sheet-filters'
import {
  FILTER_MUTATIONS,
  OPEN_FILTER_PANEL_OPERATION,
  OPEN_TABLE_FILTER_PANEL_OPERATION,
  SMART_TOGGLE_FILTER_COMMAND,
} from '../app-constants'
import { movedWith, type StructuralJournalOp } from '../edit-journal'
import { mapFilterRange } from '../moved-file-state'
import { tablesNow } from '../table-references'
import type { LazyWorkbookState, UniverRuntime } from '../univer-state'
import type { FileFilterColumn } from './file-criteria'
import { gridCriteria, putInGrid, rowIndexRanges, runQuietly } from './filters'

/// Its columns count from the sheet's first; null: the sheet's own filter was taken off.
export interface HeldFilter extends SheetFilter {
  readonly columns: readonly FileFilterColumn[] | null
}

/** The filters that were in the grid and are not now, by sheet and table ('' is the sheet's own). */
const parked = new WeakMap<LazyWorkbookState, Map<string, Map<string, HeldFilter>>>()
export function parkedOn(state: LazyWorkbookState, sheetId: string): Map<string, HeldFilter> {
  const sheets = parked.get(state) ?? new Map<string, Map<string, HeldFilter>>()
  const waiting = sheets.get(sheetId) ?? new Map<string, HeldFilter>()
  parked.set(state, sheets.set(sheetId, waiting))
  return waiting
}

export const filterModelOf = ({ univer, univerAPI }: UniverRuntime, sheetId: string) => {
  const injector = univer.__getInjector()
  const unitId = univerAPI.getActiveWorkbook()?.getId()
  return unitId && injector.has(SheetsFilterService)
    ? injector.get(SheetsFilterService).getFilterModel(unitId, sheetId)
    : null
}

export const filterInGrid = (state: LazyWorkbookState, sheetId: string): string =>
  state.filterOrigins.get(sheetId)?.table ?? ''

/** The table that holds all of `cells` and can have a filter. */
export const tableAround = (state: LazyWorkbookState, sheetId: string, cells: RangeBounds) =>
  tablesNow(state).find(
    (table) =>
      table.sheetId === sheetId &&
      table.area &&
      table.headers > 0 &&
      Rectangle.contains(table.area, cells),
  )?.name

/** The sheet's filters as they are now; one that was never in the grid is the file's. */
export function filtersOn(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
): HeldFilter[] {
  const inGrid = filterInGrid(state, sheetId)
  const waiting = parkedOn(state, sheetId)
  const all = new Map(waiting)
  const file = state.file.sheets.find(({ id }) => id === sheetId)?.tables ?? []
  const tables = tablesNow(state).filter((table) => table.sheetId === sheetId)
  for (const [at, { name, area, headers, totals, known, isNew }] of tables.entries()) {
    const was = waiting.get(name)
    all.delete(name)
    if (!area || !headers || !(isNew || was || file[at]?.autoFilterXml)) continue
    const columns = was
      ? was.columns!.map((one) => {
          // a table that was dragged took its filter along
          return { ...one, colId: one.colId + area.startColumn - was.range.startColumn }
        })
      : gridCriteria(state, file[at]?.filterColumns, file[at]?.autoFilterXml).flatMap((one) => {
          const colId = known[one.colId]?.[1]
          return typeof colId === 'number' ? { ...one, colId } : []
        })
    all.set(name, { table: name, range: { ...area, endRow: area.endRow - totals }, columns })
  }
  const model = filterModelOf(runtime, sheetId)
  const origin = state.filterOrigins.get(sheetId)
  if (model) {
    const columns = model.getAllFilterColumns().map(([, column]) => column.serialize())
    all.set(inGrid, { ...(inGrid && { table: inGrid }), range: model.getRange(), columns })
  } else if (origin?.origin === 'worksheet') all.set('', { range: origin.range, columns: null })
  else all.delete(inGrid)
  return [...all.values()]
}

/** The sheet's own filter, which no table may overlap. */
export const sheetFilterOn = (...on: Parameters<typeof filtersOn>) =>
  filtersOn(...on).find(({ table, columns }) => !table && columns)

function rowsHiddenBy({ range, columns }: HeldFilter, sheet: Worksheet): Set<number> {
  const model = new FilterModel('', '', sheet)
  model.setRange(range)
  for (const one of columns ?? []) model.setCriteria(one.colId, one)
  model.reCalc()
  const rows = model.filteredOutRows
  model.dispose()
  return rows
}

/**
 * Puts the filter of `table` ('' the sheet's own) into the grid in place of the one there, whose
 * rows stay hidden as rows. Also the one that is there, where another shares its rows, so that it
 * holds none that the other hides. No edit: nothing to undo or to save.
 */
export function bringFilter(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  table = '',
  /** a selection brings in only a filter that is there */
  follows = false,
): void {
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
  const loaded = state.flags.preloadComplete || state.editJournal.sheets.added.has(sheetId)
  if (!worksheet || !loaded) return
  const inGrid = filterInGrid(state, sheetId)
  if (follows && table === inGrid) return
  const filters = filtersOn(runtime, state, sheetId)
  const next = filters.find((one) => (one.table ?? '') === table)
  const others = filters.filter(
    ({ table: other, range, columns }) =>
      next &&
      other !== next.table &&
      columns?.length &&
      range.startRow <= next.range.endRow &&
      range.endRow >= next.range.startRow,
  )
  if (follows ? !next?.columns : table === inGrid && !others.length) return
  const waiting = parkedOn(state, sheetId)
  const now = filters.find((one) => (one.table ?? '') === inGrid)
  const sheet = worksheet.getSheet()
  const model = filterModelOf(runtime, sheetId)
  if (now) waiting.set(inGrid, now)
  if (model) {
    const hidden = { ranges: rowIndexRanges(worksheet, [...model.filteredOutRows]) }
    if (hidden.ranges.length) runQuietly(runtime, sheetId, 'set-row-hidden', hidden)
    runQuietly(runtime, sheetId, 'remove-filter')
  }
  waiting.delete(table)
  if (!next?.columns) {
    const range = next?.range ?? { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
    if (next || table)
      state.filterOrigins.set(sheetId, { origin: table ? 'table' : 'worksheet', table, range })
    else state.filterOrigins.delete(sheetId)
    return
  }
  const theirs = others.map((one) => rowsHiddenBy(one, sheet))
  const rows: number[] = []
  const { startRow, endRow } = next.range
  for (let row = startRow + 1; row <= endRow; row += 1)
    if (!sheet.getRowRawVisible(row) && !theirs.some((hidden) => hidden.has(row))) rows.push(row)
  putInGrid(runtime, worksheet, state, next, rows)
}

/**
 * Before a command: the filter it is about comes into the grid. True: it is done, as the button of
 * a table opens the panel of the grid's filter, not Univer's own, which no save reads.
 */
export function bringForCommand(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  event: { id: string; params?: object; cancel?: boolean },
): boolean {
  const { univerAPI } = runtime
  const { subUnitId, ...to } = (event.params ?? {}) as {
    subUnitId?: string
    table?: string
    range?: RangeBounds
    selections?: { range: RangeBounds }[]
    row?: number
    col?: number
  }
  const sheetId = subUnitId ?? univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
  if (!sheetId) return false
  // an Undo or Redo of a step in a filter that is not in the grid now
  if (FILTER_MUTATIONS.has(event.id) && to.table !== undefined) {
    if (to.table !== filterInGrid(state, sheetId)) bringFilter(runtime, state, sheetId, to.table)
    return false
  }
  const { row = 0, col = 0 } = to
  const follows = event.id === SetSelectionsOperation.id
  const opens = event.id === OPEN_TABLE_FILTER_PANEL_OPERATION
  let range = follows ? to.selections?.at(-1)?.range : undefined
  if (opens) range = { startRow: row, endRow: row, startColumn: col, endColumn: col }
  if (event.id === 'sheet.command.set-filter-range') range = to.range
  if (event.id === SMART_TOGGLE_FILTER_COMMAND)
    range = univerAPI.getActiveWorkbook()?.getActiveRange()?.getRange()
  if (range) bringFilter(runtime, state, sheetId, tableAround(state, sheetId, range), follows)
  if (!opens) return false
  event.cancel = true
  void univerAPI.executeCommand(OPEN_FILTER_PANEL_OPERATION, event.params)
  return true
}

/** The filters that wait, and where the grid's came from, move with rows, columns and cells. */
export function moveFilters(state: LazyWorkbookState, sheetId: string, op: StructuralJournalOp) {
  const origin = state.filterOrigins.get(sheetId)
  const mapped = (one: NonNullable<typeof origin>) => mapFilterRange(one, op)
  if (origin) state.filterOrigins.set(sheetId, movedWith(op, 'filter', origin, mapped))
  const waiting = parkedOn(state, sheetId)
  const move = (held: HeldFilter): HeldFilter => {
    const columns = held.columns?.flatMap((one) => {
      const at = { ...held.range, startColumn: one.colId, endColumn: one.colId }
      const moved = shiftCellArea(at, [op])
      return moved ? { ...one, colId: moved.startColumn } : []
    })
    return { ...mapFilterRange(held, op), columns: columns ?? null }
  }
  for (const [table, held] of waiting)
    waiting.set(table, movedWith(op, `filter ${table}`, held, move))
}
