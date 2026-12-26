// SPDX-License-Identifier: Apache-2.0
// The filters of a sheet and its tables, of which the grid shows one (docs/spec/editors/
// spreadsheet-screen.md, The filters of a sheet and its tables).
import { ObjectMatrix, Rectangle, type ICellData, type IWorksheetData } from '@univerjs/core'
import {
  INTERCEPTOR_POINT,
  SetSelectionsOperation,
  SheetInterceptorService,
} from '@univerjs/sheets'
import { AddSheetTableMutation, TableManager } from '@univerjs/preset-sheets-table'
import { FilterModel, SheetsFilterService } from '@univerjs/sheets-filter'
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { takeName } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { renameTablesInFormula } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheet-clone'
import { shiftCellArea } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import type { SheetFilter } from '@gladoffice/sheets-core/sheet-filters'
import {
  COPY_SHEET_COMMAND,
  FILTER_MUTATIONS,
  OPEN_FILTER_PANEL_OPERATION,
  OPEN_TABLE_FILTER_PANEL_OPERATION,
  SMART_TOGGLE_FILTER_COMMAND,
  SET_RANGE_VALUES_MUTATION,
} from '../app-constants'
import {
  movedWith,
  recordFilterChange,
  recordTableAdd,
  resolveDuplicateSource,
  type StructuralJournalOp,
} from '../edit-journal'
import type { CellsMovedParams } from '../formula-moves'
import { mapFilterRange } from '../moved-file-state'
import { tableAndDefinedNames } from '../workbook-names'
import { tablesOn } from '../table-references'
import { filterTable, type LazyWorkbookState, type UniverRuntime } from '../univer-state'
import type { FileFilterColumn } from './file-criteria'
import { gridCriteria, putInGrid, rowIndexRanges, runQuietly } from './filters'

/// Its columns count from the sheet's first; null: the sheet's own filter was taken off. Never
/// written into, as an Undo puts an earlier one back.
export interface HeldFilter extends SheetFilter {
  readonly columns: readonly FileFilterColumn[] | null
  readonly rows: ReadonlySet<number>
  /** where it stood first: a save says of the rows there too which are hidden */
  readonly origin?: RangeBounds | undefined
}
const NO_ROWS: ReadonlySet<number> = new Set()
const nameOf = ({ table = '' }: SheetFilter) => table

/** The filters the grid does not show, by sheet and table ('' is the sheet's own). */
const waitingIn = new WeakMap<LazyWorkbookState, Map<string, Map<string, HeldFilter>>>()
function waitingOn(state: LazyWorkbookState, sheetId: string): Map<string, HeldFilter> {
  const sheets = waitingIn.get(state) ?? new Map<string, Map<string, HeldFilter>>()
  const waiting = sheets.get(sheetId) ?? new Map<string, HeldFilter>()
  waitingIn.set(state, sheets.set(sheetId, waiting))
  return waiting
}

export const filterModelOf = ({ univer, univerAPI }: UniverRuntime, sheetId: string) => {
  const injector = univer.__getInjector()
  const unitId = univerAPI.getActiveWorkbook()?.getId()
  return unitId && injector.has(SheetsFilterService)
    ? injector.get(SheetsFilterService).getFilterModel(unitId, sheetId)
    : null
}

const filterInGrid = (state: LazyWorkbookState, sheetId: string): string =>
  state.filterOrigins.get(sheetId)?.table ?? ''

/** A row that any filter hides is filtered for the grid: a deletion and SUBTOTAL pass over it. */
export function installFilterRows(
  runtime: UniverRuntime,
  ref: { readonly current: LazyWorkbookState | null },
): void {
  filterTable.of = (sheetId) => ref.current && filterInGrid(ref.current, sheetId)
  hideAbsentButtons(runtime, ref)
  const interceptors = runtime.univer.__getInjector().get(SheetInterceptorService)
  interceptors.intercept(INTERCEPTOR_POINT.ROW_FILTERED, {
    priority: 200,
    handler: (filtered, { subUnitId, row }, next) => {
      const waiting = ref.current && waitingIn.get(ref.current)?.get(subUnitId)
      for (const { rows } of waiting?.values() ?? []) if (rows.has(row)) return true
      return next(filtered)
    },
  })
}

/** Univer draws filter buttons on every table; one whose buttons the file has off has no filter. */
function hideAbsentButtons(
  runtime: UniverRuntime,
  ref: { readonly current: LazyWorkbookState | null },
): void {
  const injector = runtime.univer.__getInjector()
  if (!injector.has(TableManager)) return
  const manager = injector.get(TableManager)
  const all = manager.getSheetFilterRangeWithState.bind(manager)
  manager.getSheetFilterRangeWithState = (unitId, sheetId) => {
    const filters = ref.current ? filtersOn(runtime, ref.current, sheetId) : undefined
    return all(unitId, sheetId).filter(
      ({ range }) =>
        !filters || filters.some((one) => one.table && Rectangle.contains(range, one.range)),
    )
  }
}

/** The table that holds all of `cells` and can have a filter. */
export const tableAround = (state: LazyWorkbookState, sheetId: string, cells: RangeBounds) =>
  tablesOn(state, sheetId).find(
    ({ area, headers }) => area && headers > 0 && Rectangle.contains(area, cells),
  )?.name

function filterShown(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
): HeldFilter | undefined {
  const model = filterModelOf(runtime, sheetId)
  const { table, range, origin } = state.filterOrigins.get(sheetId) ?? {}
  if (model) {
    const columns = model.getAllFilterColumns().map(([, column]) => column.serialize())
    return { table, range: model.getRange(), columns, rows: model.filteredOutRows, origin: range }
  }
  return origin === 'worksheet' ? { range: range!, columns: null, rows: NO_ROWS } : undefined
}

/** The sheet's filters as they are now; one that nobody has looked at is the file's. */
export function filtersOn(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
): HeldFilter[] {
  const inGrid = filterInGrid(state, sheetId)
  const shown = filterShown(runtime, state, sheetId)
  const waiting = waitingIn.get(state)?.get(sheetId)
  const source = resolveDuplicateSource(state.editJournal, sheetId)
  const file = state.file.sheets.find(({ id }) => id === source)?.tables ?? []
  const own = inGrid ? waiting?.get('') : shown
  const tables = tablesOn(state, sheetId).flatMap(
    ({ name: table, area, headers, totals, known, isNew }, at): HeldFilter[] => {
      if (!area || !headers) return []
      const range = { ...area, endRow: area.endRow - totals }
      const held = table === inGrid ? shown : waiting?.get(table)
      if (held) return [{ ...held, range }]
      if (isNew) return [{ table, range, columns: [], rows: NO_ROWS }]
      const { autoFilterXml: xml, filterColumns } = file[at]!
      if (!xml) return []
      const columns = gridCriteria(state, filterColumns, xml).flatMap((one) => {
        const colId = known[one.colId]?.[1]
        return typeof colId === 'number' ? { ...one, colId } : []
      })
      return [{ table, range, columns, rows: NO_ROWS }]
    },
  )
  return own ? [own, ...tables] : tables
}

/** The sheet's own filter, which no table may overlap. */
export const sheetFilterOn = (...on: Parameters<typeof filtersOn>) =>
  filtersOn(...on).find(({ table, columns }) => !table && columns)

/**
 * Gives each filter of the file the rows it hides, once all cells are there: the file only says that
 * a row is hidden. Where tables stand side by side it is the filter whose criteria say so, else
 * the one with a criterion that has no form here (a colour).
 */
export function shareRows(runtime: UniverRuntime, state: LazyWorkbookState, sheetId: string): void {
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
  if (!worksheet || !state.flags.preloadComplete) return
  if (!state.appliedFilterSheets.has(sheetId) || waitingIn.get(state)?.has(sheetId)) return
  const waiting = waitingOn(state, sheetId)
  const inGrid = filterInGrid(state, sheetId)
  const filters = filtersOn(runtime, state, sheetId).filter(({ columns }) => columns?.length)
  if (filters.every((one) => nameOf(one) === inGrid)) return
  const sheet = worksheet.getSheet()
  const shares = filters.map((one) => {
    const model = new FilterModel('', '', sheet)
    model.setRange(one.range)
    for (const column of one.columns!) model.setCriteria(column.colId, column)
    model.reCalc()
    const says = model.filteredOutRows
    model.dispose()
    const unread = one.columns!.some(({ file }) => file !== undefined)
    return { one, says, unread, rows: new Set<number>() }
  })
  const claimed: number[] = []
  for (let row = 0; row <= Math.max(...filters.map(({ range }) => range.endRow)); row += 1) {
    if (sheet.getRowVisible(row)) continue
    const over = shares.filter(({ one: { range } }) => row > range.startRow && row <= range.endRow)
    const [sure, unread] = [over.filter(({ says }) => says.has(row)), over.filter((s) => s.unread)]
    for (const { rows } of [sure, unread, over].find((some) => some.length) ?? []) rows.add(row)
    if (over.length && !sheet.getRowRawVisible(row)) claimed.push(row)
  }
  for (const { one, rows } of shares)
    if (nameOf(one) !== inGrid) waiting.set(nameOf(one), { ...one, rows })
    else filterModelOf(runtime, sheetId)!.filteredOutRows = rows
  if (claimed.length)
    runQuietly(runtime, sheetId, 'set-row-visible', { ranges: rowIndexRanges(worksheet, claimed) })
}

/** Has the grid show `next`, the filter of `table`; undefined: there is none. */
function show(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  table: string,
  next: HeldFilter | undefined,
): void {
  if (filterModelOf(runtime, sheetId)) runQuietly(runtime, sheetId, 'remove-filter')
  if (next?.columns) {
    const worksheet = runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId(sheetId)!
    putInGrid(runtime, worksheet, state, next)
  } else if (next || table) {
    const range = next?.range ?? { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
    state.filterOrigins.set(sheetId, { origin: table ? 'table' : 'worksheet', table, range })
  } else state.filterOrigins.delete(sheetId)
}

/** Makes `value` the filter of `table` ('' the sheet's own), shown or not; undefined: none. */
export function putFilter(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  table: string,
  value?: HeldFilter,
): void {
  const waiting = waitingOn(state, sheetId)
  if (table !== filterInGrid(state, sheetId)) {
    if (value) waiting.set(table, value)
    else waiting.delete(table)
  } else if (value || !table) show(runtime, state, sheetId, table, value)
  else {
    show(runtime, state, sheetId, '', waiting.get(''))
    waiting.delete('')
  }
}

/**
 * Has the grid show the filter of `table` ('' the sheet's own). The one it showed waits as it is, so
 * this is no edit: the same rows stay hidden, and there is nothing to undo or to save.
 */
export function bringFilter(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  table = '',
  /** a selection brings in only a filter that is there */
  follows = false,
): void {
  const loaded = state.flags.preloadComplete || state.editJournal.sheets.added.has(sheetId)
  const inGrid = filterInGrid(state, sheetId)
  if (!loaded || table === inGrid) return
  const next = filtersOn(runtime, state, sheetId).find((one) => nameOf(one) === table)
  if (follows && !next?.columns) return
  const waiting = waitingOn(state, sheetId)
  const shown = filterShown(runtime, state, sheetId)
  if (shown) waiting.set(inGrid, shown)
  waiting.delete(table)
  show(runtime, state, sheetId, table, next)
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
    table?: string | null
    range?: RangeBounds
    selections?: { range: RangeBounds }[]
    row?: number
    col?: number
  }
  const sheetId = subUnitId ?? univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
  if (!sheetId) return false
  if (event.id === AddSheetTableMutation.id) {
    const table = state.editJournal.tableAdds.find(
      (t) => t.sheetId === sheetId && Rectangle.equals(t.area, to.range!),
    )
    if (table) (event.params as { name: string }).name = table.name
  }
  if (FILTER_MUTATIONS.has(event.id)) {
    // a step in a filter that is not in the grid now
    if (typeof to.table === 'string') bringFilter(runtime, state, sheetId, to.table)
    // what a column hid before rows moved would be hidden again
    for (const [, column] of filterModelOf(runtime, sheetId)?.getAllFilterColumns() ?? [])
      (column as unknown as { __clearCache(): void }).__clearCache()
    return false
  }
  // the grid copies the one it shows, and `copyTablesAndFilters` those of the tables that the copy has
  if (event.id === COPY_SHEET_COMMAND) bringFilter(runtime, state, sheetId)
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

/** The filters that wait, and where the grid's came from, move with rows and columns. */
export function moveFilters(state: LazyWorkbookState, sheetId: string, op: StructuralJournalOp) {
  const origin = state.filterOrigins.get(sheetId)
  const mapped = <T extends { range: RangeBounds }>(one: T) => mapFilterRange(one, op)
  if (origin) state.filterOrigins.set(sheetId, movedWith(op, 'filter', origin, mapped))
  const move = (held: HeldFilter): HeldFilter => ({
    ...mapped(held),
    origin: held.origin && mapped({ range: held.origin }).range,
    columns:
      held.columns?.flatMap((one) => {
        const at = { ...held.range, startColumn: one.colId, endColumn: one.colId }
        const moved = shiftCellArea(at, [op])
        return moved ? { ...one, colId: moved.startColumn } : []
      }) ?? null,
    rows: new Set(
      [...held.rows].flatMap((row) => {
        const line = { startRow: row, endRow: row, startColumn: 0, endColumn: 0 }
        return shiftCellArea(line, [op])?.startRow ?? []
      }),
    ),
  })
  const waiting = waitingIn.get(state)?.get(sheetId) ?? []
  for (const [table, held] of waiting)
    waitingOn(state, sheetId).set(table, movedWith(op, `filter ${table}`, held, move))
}

/** A filter that waits goes along with cells that are dragged; it is an edit, as it hides other
 *  rows then. The grid moves its own. */
export function dragFilters(state: LazyWorkbookState, { subUnitId, op, undo }: CellsMovedParams) {
  const tables = tablesOn(state, subUnitId)
  for (const [table, held] of waitingIn.get(state)?.get(subUnitId) ?? []) {
    const { range } = held
    const own = op?.kind === 'move-range' && { ...op, ...(undo && { from: op.to, to: op.from }) }
    const area = table
      ? tables.find(({ name }) => name === table)?.area
      : own && !own.toSheet && shiftCellArea(range, [own])
    if (!area) continue
    const down = area.startRow - range.startRow
    const right = area.startColumn - range.startColumn
    if (!down && !right) continue
    waitingOn(state, subUnitId).set(table, {
      ...held,
      range: area,
      columns: held.columns?.map((one) => ({ ...one, colId: one.colId + right })) ?? null,
      rows: new Set([...held.rows].map((row) => row + down)),
      origin: held.origin ?? range,
    })
    recordFilterChange(state.editJournal, subUnitId, table)
  }
}

/// The save clones only tables already in the file. The journal owns the others.
export function copyTablesAndFilters(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  { id: sheetId, cellData }: IWorksheetData,
  sourceSheetId: string,
) {
  const { editJournal: journal } = state
  const copies = new Map<string, string>()
  const taken = new Set(tableAndDefinedNames(runtime, state).map((name) => name.toLowerCase()))
  for (const table of journal.tableAdds) {
    if (table.sheetId !== sourceSheetId) continue
    const name = takeName(`${table.name}_`, taken, 2)
    recordTableAdd(journal, { ...table, sheetId, name })
    copies.set(table.name, name)
    if (journal.filtersEdited.delete(`${sheetId} ${table.name}`))
      recordFilterChange(journal, sheetId, name)
  }
  for (const [from, held] of waitingIn.get(state)?.get(sourceSheetId) ?? []) {
    const table = copies.get(from) ?? from
    waitingOn(state, sheetId).set(table, { ...held, table })
  }
  if (!copies.size) return
  const cells = new ObjectMatrix<ICellData>()
  for (const { row, column, formula } of journal.cells.get(sheetId)?.values() ?? []) {
    if (!formula) continue
    const f = renameTablesInFormula(formula, copies)
    if (f === formula) continue
    // Redo inserts a fresh clone of the command's sheet.
    cellData[row]![column]!.f = f
    cells.setValue(row, column, { f })
  }
  if (cells.hasValue())
    runtime.univerAPI.syncExecuteCommand(SET_RANGE_VALUES_MUTATION, {
      unitId: runtime.univerAPI.getActiveWorkbook()!.getId(),
      subUnitId: sheetId,
      cellValue: cells.getMatrix(),
    })
}
