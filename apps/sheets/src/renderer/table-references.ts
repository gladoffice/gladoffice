// SPDX-License-Identifier: Apache-2.0
// Table references (docs/spec/editors/spreadsheet.md, Table references): the person and the file
// have `Items[Cost]`, the engine computes the cells it stands for now.
import { ICommandService } from '@univerjs/core'
import { IDefinedNamesService, ISuperTableService } from '@univerjs/engine-formula'
import { decodeXlsxEscapes } from '@gladoffice/xlsx-gateway/gateway/xlsx-escapes'
import { shiftCellArea } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { areaText, type Area } from '@gladoffice/xlsx-gateway/glad/move-references'
import { isCellMove } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { formatSheetQualifier } from '@gladoffice/xlsx-gateway/glad/sheet-references'
import { editTableReferences, tableRequest } from '@gladoffice/xlsx-gateway/glad/table-references'
import { START_MUTATION } from './calc-options'
import { resolveDuplicateSource, type EditJournal } from './edit-journal'
import { timeOf } from './edit-journal-moves'
import { takeColumnName } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { engineChanged } from './formula-parser'
import { nameNow } from './moved-file-state'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

type TableNow = ReturnType<typeof tablesNow>[number]
/** The column of the sheet a name stands for; null when it is deleted. */
type Column = readonly [name: string, at: number | null]
type EngineTable = TableNow & {
  readonly sheet: string
  readonly columns: ReadonlyMap<string, number | null>
  /** every header is a text of its own, so the save names no column otherwise than the grid */
  readonly plain: boolean
}

/** Of the open workbook, by name; all names in lower case. */
let tables: ReadonlyMap<string, EngineTable> = new Map()

/** Where a table of the file and each of its columns stand; null when they are deleted. */
function placeNow(
  { sheets, structuralOps, tableGrowth }: EditJournal,
  sheetId: string,
  range: Area,
  name: string,
) {
  let area: Area | null = sheets.removed.has(sheetId) ? null : range
  let columns = Array.from({ length: range.endColumn - range.startColumn + 1 }, (_, at) => {
    const column = range.startColumn + at
    return { ...range, startColumn: column, endColumn: column } as Area | null
  })
  const growth = (tableGrowth.get(sheetId) ?? []).filter((g) => g.name === name)
  for (const op of [...(structuralOps.get(sheetId) ?? []), null]) {
    while (area && growth.length && (!op || growth[0]!.after < timeOf(op))) {
      const step = growth.shift()!
      area = { ...area, endRow: area.endRow + step.rows, endColumn: area.endColumn + step.columns }
      if (step.rows) columns = columns.map((c) => c && { ...c, endRow: c.endRow + step.rows })
    }
    if (!op) break
    const after: Area | null = area && shiftCellArea(area, [op])
    if (!area || !after) return null
    // cells that move by themselves take the table along only when they are all of it
    if (!isCellMove(op) || areaText(after) !== areaText(area))
      columns = columns.map((column) => column && shiftCellArea(column, [op]))
    area = after
  }
  return area && { area, columns: columns.map((column) => column?.startColumn ?? null) }
}

const fileTables = ({ file, editJournal }: LazyWorkbookState, source?: string, sheetId = source!) =>
  (file.sheets.find(({ id }) => id === source)?.tables ?? []).map(
    ({ name = '', range, columns = [], calculatedColumns, headerRowCount, totalsRowCount }) => {
      const now = placeNow(editJournal, sheetId, range, name)
      const counts = { headers: headerRowCount, totals: totalsRowCount ?? 0 }
      const known = columns.map(
        (column, at) => [decodeXlsxEscapes(column), now?.columns[at] ?? null] as Column,
      )
      const calculated = (calculatedColumns ?? []).flatMap((at) => now?.columns[at] ?? [])
      return { name, sheetId, range, area: now?.area, ...counts, known, calculated, isNew: false }
    },
  )

// The gateway applies growth after all structural edits.
export function toSaveTableGrowth(runtime: UniverRuntime, state: LazyWorkbookState) {
  const journal = state.editJournal
  return [...journal.tableGrowth.keys()].flatMap((sheetId) =>
    fileTables(state, resolveDuplicateSource(journal, sheetId), sheetId).flatMap(
      ({ name, range, area, headers, known }) => {
        if (!area) return []
        const base = shiftCellArea(range, journal.structuralOps.get(sheetId) ?? [])
        if (!base) return []
        const appendRows = area.endRow - base.endRow
        if (!appendRows && area.endColumn === base.endColumn) return []
        const sheet = runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId(sheetId)!.getSheet()
        const taken = new Set(known.map(([text]) => text.toLowerCase()))
        const appendColumns = []
        for (let c = base.endColumn + 1; c <= area.endColumn; c++) {
          const text = headers ? String(sheet.getCellRaw(area.startRow, c)?.v ?? '').trim() : ''
          appendColumns.push(takeColumnName(text, taken))
        }
        return [{ sheetId, name, appendRows, appendColumns }]
      },
    ),
  )
}

const sessionTables = ({ editJournal }: LazyWorkbookState) =>
  editJournal.tableAdds.map(({ sheetId, name, area, columnNames }) => ({
    name,
    sheetId,
    area: editJournal.sheets.removed.has(sheetId) ? undefined : area,
    headers: 1,
    totals: 0,
    known: columnNames.map((column, at) => [column, area.startColumn + at] as Column),
    calculated: [] as number[],
    isNew: true,
  }))

/** The tables of the file and of the session as they are now; one that is deleted has no `area`. */
export const tablesNow = (state: LazyWorkbookState) => [
  ...state.file.sheets.flatMap(({ id }) => fileTables(state, id)),
  ...sessionTables(state),
]

/** Those of one sheet, also of a duplicated one, whose copies have the names of their sources. */
export const tablesOn = (state: LazyWorkbookState, sheetId: string) => [
  ...fileTables(state, resolveDuplicateSource(state.editJournal, sheetId), sheetId),
  ...sessionTables(state).filter((table) => table.sheetId === sheetId),
]

/** The table a cell stands in; none on a copied sheet, whose tables get their names in the save. */
export const tableAt = (state: LazyWorkbookState, sheetId: string, row: number, column: number) =>
  tablesNow(state).find(
    ({ sheetId: on, area }) =>
      on === sheetId &&
      area &&
      row >= area.startRow &&
      row <= area.endRow &&
      column >= area.startColumn &&
      column <= area.endColumn,
  )

/** The table with the headers the grid has. A formula of the file has the names of the file, also
 *  after a header was changed. */
function forEngine(runtime: UniverRuntime, state: LazyWorkbookState, table: TableNow): EngineTable {
  const { sheetId, area, headers, known, isNew } = table
  const cells = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)?.getSheet()
  const written: Column[] = []
  let plain = true
  for (let at = area?.startColumn ?? 1; headers > 0 && at <= (area?.endColumn ?? 0); at += 1) {
    const cell = cells?.getCellRaw(area!.startRow, at)
    const text = cell?.p?.body?.dataStream.replace(/\r\n$/, '') ?? String(cell?.v ?? '')
    plain &&= typeof cell?.v === 'string' && cell.v !== '' && !cell.f && !cell.si
    written.push([text.replace(/\r/g, '\n'), at])
  }
  const lower = ([name]: Column) => name.toLowerCase()
  plain &&= new Set(written.map(lower)).size === written.length
  // of two equal names the first counts; a deleted column's may stand over another one now
  const stand = known.filter(([, at]) => at !== null)
  const names = isNew ? [...written, ...known] : [...stand, ...written, ...known]
  const columns = new Map(names.reverse().map((column) => [lower(column), column[1]]))
  return { ...table, sheet: nameNow(state, sheetId), columns, plain }
}

/** The engine's own reference to a table's row reads the row of its formula: a table of its own as
 *  wide as the sheet, whose columns are named by their number. Univer takes no '_' in its name. */
export const TABLE_ROWS = 'GladofficeRows'
const rowsOf = (table: string) =>
  TABLE_ROWS + Array.from(table.toLowerCase(), (letter) => letter.codePointAt(0)!).join('x')

/** The table's name alone, for its data. */
const BARE_NAME =
  /"[^"]*"|'(?:[^']|'')*'|\[(?:'[^]|[^[\]']|\[(?:'[^]|[^\]'])*\])*\]|(?<![\p{L}\p{N}_.\\!\]#])([\p{L}_\\][\p{L}\p{M}\p{N}_.\\]*)(?![\p{L}\p{M}\p{N}_.\\([!])/gu
const LET_OR_LAMBDA = /(?<![\p{L}\p{N}_])(LET|LAMBDA)\s*\(/iu
const LET_TOKENS =
  /"[^"]*"|'(?:[^']|'')*'|\[(?:'[^]|[^[\]']|\[(?:'[^]|[^\]'])*\])*\]|[(){},]|(?<=([(,]?)\s*)([\p{L}_\\][\p{L}\p{M}\p{N}_.\\]*)(?=\s*([,(]?))/gu

/** The names a `LET` or `LAMBDA` of the formula gives, in lower case: one may be spelled like a
 *  table. Such a name is the whole of an argument, in a `LET` of every second one. */
function variablesOf(formula: string): Set<string> {
  const variables = new Set<string>()
  if (!LET_OR_LAMBDA.test(formula)) return variables
  const calls = [{ name: '', at: 0 }]
  let called = ''
  for (const [text, before, name, after] of formula.matchAll(LET_TOKENS)) {
    const call = calls.at(-1)!
    if (text === '(' || text === '{') calls.push({ name: called, at: 0 })
    else if ((text === ')' || text === '}') && calls.length > 1) calls.pop()
    else if (text === ',') call.at += 1
    else if (name && before && after === ',')
      if (call.name === 'LAMBDA' || (call.name === 'LET' && call.at % 2 === 0))
        variables.add(name.toLowerCase())
    called = name && after === '(' ? name.toUpperCase().replace(/^_XLFN\./, '') : ''
  }
  return variables
}
/** The formula with `Items[]` for a table's name alone. */
function withBrackets(formula: string, isTable: (name: string) => boolean): string {
  const variables = variablesOf(formula)
  return formula.replace(BARE_NAME, (match, name?: string) =>
    name && isTable(name) && !variables.has(name.toLowerCase()) ? `${name}[]` : match,
  )
}
const EVERY_COLUMN = new Map(Array.from({ length: 16_384 }, (_, at) => [`c${at}`, at]))

/** The formula with the cells its table references stand for; `used` gets the tables. */
export function expandTables(
  formula: string,
  used?: Set<string>,
  isName: (name: string) => boolean = () => false,
): string {
  if (tables.size === 0) return formula
  const named = withBrackets(formula, (name) => tables.has(name.toLowerCase()) && !isName(name))
  return editTableReferences(named, (name, asked, isEnd) => {
    const table = tables.get(name.toLowerCase())
    const { parts, columns: names } = tableRequest(asked)
    if (!table || names.some((column) => !table.columns.has(column))) return undefined
    used?.add(table.name)
    const { sheet, area } = table
    const asks = names.map((column) => table.columns.get(column)!)
    if (!area || asks.includes(null as never)) return '#REF!'
    const columns = asks.length > 0 ? asks : [area.startColumn, area.endColumn]
    const [startColumn, endColumn] = [Math.min(...columns), Math.max(...columns)]
    const [first, last] = [area.startRow + table.headers, area.endRow - table.totals]
    const cellsOf = (startRow: number, endRow: number) => {
      const cells = areaText({ startRow, endRow, startColumn, endColumn })
      return `${formatSheetQualifier(sheet)}!${cells.replace(/[A-Z]+|\d+/g, '$$$&')}`
    }
    if (parts.includes('#this row'))
      // the engine joins no row to a cell, but an INDEX, as in a running total
      return isEnd && startColumn === endColumn && first < last
        ? `INDEX(${cellsOf(first, last)},ROW()-${first})`
        : `${rowsOf(table.name)}[[#This Row],[c${startColumn}]:[c${endColumn}]]`
    const rows = (parts.length > 0 ? parts : ['#data']).map(
      (part) =>
        ({
          '#all': [area.startRow, area.endRow],
          '#data': [first, last],
          '#headers': [area.startRow, first - 1],
          '#totals': [last + 1, area.endRow],
        })[part],
    )
    if (rows.includes(undefined)) return undefined
    const startRow = Math.min(...rows.map((row) => row![0]!))
    const endRow = Math.max(...rows.map((row) => row![1]!))
    if (startRow > endRow) return '#REF!'
    return cellsOf(startRow, endRow)
  })
}

/** Whether a range of the formula, asked for only where a table has one row, ends in the row of a table that is left with one row: the engine
 *  joins no cell to that, and an IFERROR would hide it. */
export function endsInLoneRow(ask: () => string | undefined): boolean {
  const lone = (table?: EngineTable) =>
    !!table?.area && table.area.startRow + table.headers === table.area.endRow - table.totals
  if (![...tables.values()].some(lone)) return false
  const formula = ask()
  if (!formula) return false
  let found = false
  editTableReferences(formula, (name, asked, isEnd) => {
    found ||=
      isEnd &&
      lone(tables.get(name.toLowerCase())) &&
      tableRequest(asked).parts.includes('#this row')
    return undefined
  })
  return found
}

export const namesTable = (formula: string) => expandTables(formula) !== formula

/** An insert and a delete can cancel in the save list. The line move lasts until Undo. */
export function watchCutTables(state: LazyWorkbookState): () => void {
  const { lineMoves, step } = state.editJournal
  const width = ({ area }: TableNow) => (area ? area.endColumn - area.startColumn : -1)
  const before = tablesNow(state)
  return () => {
    const { cutTables } = lineMoves.get(step!.mutation)!
    const now = new Map(tablesNow(state).map((table) => [table.name, width(table)]))
    for (const table of before)
      if ((now.get(table.name) ?? -1) < width(table)) cutTables.push(table.name.toLowerCase())
  }
}

/** A formula as a save writes it: `#REF!` for what names a deleted table, or no column of a table
 *  that lost one, which Excel would repair the file for. What is not certain is left as it is
 *  written. The grid and the journal keep the words, for an Undo. */
export function deletedAsErrors(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
): (formula: string) => string {
  const now = new Map(
    tablesNow(state).map((table) => [table.name.toLowerCase(), forEngine(runtime, state, table)]),
  )
  const cutTables = new Set<string>()
  for (const move of state.editJournal.lineMoves.values())
    for (const name of move.cutTables) cutTables.add(name)
  const unitId = runtime.univerAPI.getActiveWorkbook()?.getId() ?? ''
  const names = runtime.univer.__getInjector().get(IDefinedNamesService)
  const isDeleted = (name: string) =>
    cutTables.has(name.toLowerCase()) &&
    !now.get(name.toLowerCase())?.area &&
    !names.getValueByName(unitId, name)
  return (formula) =>
    editTableReferences(withBrackets(formula, isDeleted), (name, asked) => {
      const table = now.get(name.toLowerCase())
      const cut = cutTables.has(name.toLowerCase())
      if (!table) return cut ? '#REF!' : undefined
      // a space or '#' at an end may belong to the writing, and without headers the save names columns
      const gone = (column: string) =>
        table.columns.get(column) === null ||
        (cut && table.headers > 0 && !table.columns.has(column) && !/^[\s#]|\s$/.test(column))
      const lost = !table.area || (table.plain && tableRequest(asked).columns.some(gone))
      return lost ? '#REF!' : undefined
    })
}

/** Finds the tables anew; the names of those that changed. */
export function readTables(runtime: UniverRuntime, state: LazyWorkbookState | null): string[] {
  const before = tables
  const now = state ? tablesNow(state).map((table) => forEngine(runtime, state, table)) : []
  tables = new Map(now.map((table) => [table.name.toLowerCase(), table]))
  const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
  if (unitId && now.length > 0) {
    const service = runtime.univer.__getInjector().get(ISuperTableService)
    for (const { name, sheetId, area, headers, totals } of now)
      if (area)
        service.registerTable(unitId, rowsOf(name), {
          sheetId,
          // Univer takes the first row for the headers
          range: {
            startRow: area.startRow + headers - 1,
            endRow: area.endRow - totals,
            startColumn: 0,
            endColumn: 16_383,
          },
          titleMap: EVERY_COLUMN,
        })
  }
  const text = (table?: EngineTable) => table && JSON.stringify([table, [...table.columns]])
  const changed = [...new Map([...before, ...tables])]
    .filter(([key]) => text(before.get(key)) !== text(tables.get(key)))
    .map(([, { name }]) => name)
  if (changed.length > 0) engineChanged()
  return changed
}

/** Stands for a table that a formula names in a text, which its INDIRECT reads. */
export const ANY_TABLE = 'INDIRECT('

/** Has the engine read a formula anew when a table it names has moved or changed. To be installed
 *  after the hooks that hold a calculation back: a change is told once. */
export function installTableReferences(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
): void {
  runtime.univer
    .__getInjector()
    .get(ICommandService)
    .beforeCommandExecuted(({ id, params }) => {
      const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
      if (id !== START_MUTATION || !unitId) return
      const changed = readTables(runtime, stateRef.current)
      if (changed.length === 0) return
      const start = params as { dirtyDefinedNameMap?: Record<string, Record<string, string>> }
      const names = ((start.dirtyDefinedNameMap ??= {})[unitId] ??= {})
      for (const name of [...changed, ANY_TABLE]) names[name] = '1'
    })
}
