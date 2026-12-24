// SPDX-License-Identifier: Apache-2.0
// Held values an edit has overtaken (docs/spec/editors/spreadsheet.md, Held values). The file's
// value is the answer as long as its formula reads what it read there: the same cells in the same
// order, none of them written and no formula among them overtaken itself. How the cells moved
// since does not matter. What cannot be told counts as overtaken.
import {
  areasOf,
  areaText,
  moveFormula,
  moveRange,
  offsetFormula,
  type Area,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import {
  sameSheetName,
  scanSheetRanges,
  scanSheetReferences,
} from '@gladoffice/xlsx-gateway/glad/sheet-references'
import type { WorkbookSaveRequest } from '../shared/desktop-api'
import { resolveDuplicateSource } from './edit-journal'
import { fileCellFinder, fileFormulaAt, lazySheetScreenExtent, sheetToRead } from './file-cells'
import { cellKey, keyColumn, keyRow } from './formula-closure'
import { isHeld } from './held-cells'
import { movesFor, nameNow } from './moved-file-state'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/** Answers anew each time, or reads cells its text does not name. */
const READS_ANYTHING =
  /\b(?:INDIRECT|OFFSET|GETPIVOTDATA|NOW|TODAY|RAND\w*)\s*\(|\)\s*:|:\s*[\p{L}_][\p{L}\p{N}_.]*\s*\(/iu
const READS_PLACES = /\b(?:ROW|COLUMN|CELL|FORMULATEXT|SHEETS?)\s*\(/i
const READS_HIDDEN_ROWS = /\b(?:SUBTOTAL|AGGREGATE)\s*\(/i
/** A table's name, none inside the table itself, and what is asked of it. */
const TABLE = /([\p{L}_\\][\p{L}\p{M}\p{N}_.\\]*)?\[((?:[^[\]']|'.|\[(?:[^[\]']|'.)*\])*)\]/gu

interface Place {
  readonly sheetId: string
  readonly row: number
  readonly column: number
}
type Read = Area & { readonly sheetId: string }
type Table = Read & {
  readonly name?: string | undefined
  readonly columns?: readonly string[] | undefined
}

/** The workbook as the file has it, or as it is now. */
interface View {
  readonly tabs: readonly { readonly id: string; readonly name: string }[]
  readonly names: readonly { readonly name: string; readonly formula: string }[]
  readonly tables: readonly Table[]
}

const cellArea = (row: number, column: number): Area => ({
  startRow: row,
  endRow: row,
  startColumn: column,
  endColumn: column,
})

const touches = (a: Area, b: Area) =>
  a.startRow <= b.endRow &&
  a.endRow >= b.startRow &&
  a.startColumn <= b.endColumn &&
  a.endColumn >= b.startColumn

const isNamed = (name: string, one: { readonly name?: string | undefined }) =>
  one.name?.toLowerCase() === name.toLowerCase()

/** What the names in a formula stand for; of a name several sheets have, every definition. */
function namesIn(text: string, { names, tables }: View) {
  const found = scanSheetReferences(text, true).filter(({ external }) => !external)
  return {
    definitions: found.flatMap(({ name }) => names.filter((one) => isNamed(name, one))),
    tables: found.flatMap(({ name }) => tables.filter((one) => isNamed(name, one))),
  }
}

/** Where the columns stand that `[Cost]`, `[@Cost]` or `[[#This Row],[Cost]:[Tax]]` asks for. */
const columnsIn = (asked: string, columns: readonly string[]) =>
  (asked.match(/\[(?:[^[\]']|'.)*\]/g) ?? [`[${asked.replace(/^@/, '')}]`])
    .map((part) => part.slice(1, -1).replace(/'(.)/g, '$1').toLowerCase())
    .map((wanted) => columns.findIndex((column) => column.toLowerCase() === wanted))
    .filter((index) => index >= 0)

/** What a formula at a place reads, in the order of its text; null when that cannot be told. */
function readsOf(text: string, at: Place, view: View): Read[] | null {
  if (READS_ANYTHING.test(text)) return null
  const reads: Read[] = []
  for (const { first, second } of scanSheetRanges(text)) {
    const { qualifier } = first
    if (qualifier?.last !== undefined) return null
    const sheetId = qualifier
      ? view.tabs.find(({ name }) => sameSheetName(name, qualifier.first))?.id
      : at.sheetId
    const areas = areasOf(`${first.address} ${second?.address ?? ''}`)
    if (areas.length === 0 || sheetId === undefined) continue
    reads.push({
      sheetId,
      startRow: Math.min(...areas.map(({ startRow }) => startRow)),
      endRow: Math.max(...areas.map(({ endRow }) => endRow)),
      startColumn: Math.min(...areas.map(({ startColumn }) => startColumn)),
      endColumn: Math.max(...areas.map(({ endColumn }) => endColumn)),
    })
  }
  const { definitions, tables } = namesIn(text, view)
  reads.push(...tables)
  for (const definition of definitions) {
    const names = view.names.filter((other) => other !== definition)
    const more = readsOf(offsetFormula(definition.formula, at.row, at.column), at, {
      ...view,
      names,
    })
    if (!more) return null
    reads.push(...more)
  }
  for (const [, name, asked] of text.replace(/"[^"]*"/g, '""').matchAll(TABLE)) {
    const table = view.tables.find((one) =>
      name
        ? isNamed(name, one)
        : one.sheetId === at.sheetId && touches(one, cellArea(at.row, at.column)),
    )
    const columns = columnsIn(asked!, table?.columns ?? []).map((n) => table!.startColumn + n)
    // [1]Data!A1 is another workbook
    if (!table || (!name && columns.length === 0)) continue
    reads.push({
      ...table,
      ...(/^@|#This Row/i.test(asked!) && { startRow: at.row, endRow: at.row }),
      ...(columns.length > 0 && {
        startColumn: Math.min(...columns),
        endColumn: Math.max(...columns),
      }),
    })
  }
  return reads
}

const SHEET = 2 ** 34
/** More places than a workbook computed here has, unless rows were inserted by the million. */
const MOST_PLACES = 4_000_000
/** Of a cell; 0 for one without a formula. */
const [FORMULA, CURRENT, OVERTAKEN] = [1, 2, 3]
const NO_GRID = {
  rows: 0,
  columns: 0,
  from: new Float64Array(),
  verdicts: new Uint8Array(),
  written: [{ startRow: 0, endRow: Infinity, startColumn: 0, endColumn: Infinity }],
}

/** Whether an edit has overtaken the held value of a cell. */
function overtakenValues(runtime: UniverRuntime, state: LazyWorkbookState) {
  const { editJournal: journal, file } = state
  const { moves } = movesFor(state, '')
  const hidRows =
    journal.filterDirty.size > 0 ||
    [...journal.structuralOps.values()].flat().some(({ kind }) => /^set-rows-[ho]/.test(kind))
  const then: View = {
    tabs: file.sheets,
    names: file.definedNames,
    tables: file.sheets.flatMap(({ id, tables }) =>
      tables.map(({ name, columns, range }) => ({ ...range, name, columns, sheetId: id })),
    ),
  }
  const now: View = {
    tabs: file.sheets.map(({ id }) => ({ id, name: nameNow(state, id) })),
    names: then.names.map(({ name, formula }) => ({
      name,
      formula: moves.reduce((text, move) => moveFormula(text, '', move), formula),
    })),
    tables: then.tables.flatMap((table) => {
      const sheet = nameNow(state, table.sheetId)
      const ref = moves.reduce<string | null>(
        (range, move) => range && moveRange(range, sheet, move),
        areaText(table),
      )
      return ref ? [{ ...table, ...areasOf(ref)[0]! }] : []
    }),
  }

  /** The place in the file of a sheet's first cell; every place is one number. */
  const start = (sheetId: string) =>
    file.sheets.findIndex(({ id }) => id === resolveDuplicateSource(journal, sheetId)) * SHEET

  function readGrid(sheetId: string) {
    const meta = sheetToRead(state, resolveDuplicateSource(journal, sheetId) ?? sheetId)
    const extent = lazySheetScreenExtent(state, sheetId, Infinity, meta)
    const rows = Math.max(meta?.rowCount ?? 0, extent?.rows ?? 0)
    const columns = Math.max(meta?.columnCount ?? 0, extent?.columns ?? 0)
    if (rows * columns > MOST_PLACES) return null
    /** by place, where its cell stood in the file; -1 for a cell made here */
    const from = new Float64Array(rows * columns).fill(-1)
    const find = fileCellFinder(journal, sheetId)
    for (let at = 0; at < from.length; at += 1) {
      const was = find(Math.floor(at / columns), at % columns)
      if (was) from[at] = start(was.sheetId) + cellKey(was.row, was.column)
    }
    const verdicts = new Uint8Array(from.length)
    const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
    const cells = sheet?.getSheet().getCellMatrix()
    cells?.forValue((row, column, cell) => {
      if (row < rows && column < columns && (cell?.f || cell?.si || isHeld(cell)))
        verdicts[row * columns + column] = FORMULA
    })
    const written: Area[] = [...(journal.bulkConstantFills.get(sheetId) ?? [])]
    for (const { hasValue, row, column } of journal.cells.get(sheetId)?.values() ?? [])
      if (hasValue) written.push(cellArea(row, column))
    return { rows, columns, from, verdicts, written }
  }
  const grids = new Map<string, ReturnType<typeof readGrid>>()
  const gridOf = (sheetId: string) => {
    if (!grids.has(sheetId)) grids.set(sheetId, readGrid(sheetId))
    return grids.get(sheetId)
  }

  const compared = new Map<string, boolean>()
  function readsTheSame(was: Read, is: Read): boolean {
    const key = `${was.sheetId}!${areaText(was)}=${is.sheetId}!${areaText(is)}`
    const known = compared.get(key)
    if (known !== undefined) return known
    const { rows, columns, from, verdicts, written } = gridOf(is.sheetId) ?? NO_GRID
    let same =
      was.endRow - was.startRow === is.endRow - is.startRow &&
      was.endColumn - was.startColumn === is.endColumn - is.startColumn &&
      !written.some((area) => touches(area, is))
    const first = start(was.sheetId) + cellKey(was.startRow, was.startColumn)
    for (let row = is.startRow; same && row <= Math.min(is.endRow, rows - 1); row += 1)
      for (
        let column = is.startColumn;
        same && column <= Math.min(is.endColumn, columns - 1);
        column += 1
      ) {
        const at = row * columns + column
        same =
          from[at] === first + cellKey(row - is.startRow, column - is.startColumn) &&
          (verdicts[at] === 0 ||
            verdicts[at] === CURRENT ||
            !overtaken({ sheetId: is.sheetId, row, column }))
      }
    compared.set(key, same)
    return same
  }

  function decide(place: Place): boolean {
    const { sheetId, row, column } = place
    const { columns, from: places } = gridOf(sheetId) ?? NO_GRID
    const from = places[row * columns + column] ?? -1
    if (from < 0) return true
    const was = {
      sheetId: file.sheets[Math.floor(from / SHEET)]!.id,
      row: keyRow(from % SHEET),
      column: keyColumn(from % SHEET),
    }
    const text = state.formulaText.get(was.sheetId)?.get(`${was.row}:${was.column}`)
    if (
      // a result of an array, or a formula that was not read
      text === undefined ||
      (moves.length > 0 && READS_PLACES.test(text)) ||
      (hidRows && READS_HIDDEN_ROWS.test(text)) ||
      (journal.definedNames.dirty && namesIn(text, then).definitions.length > 0)
    )
      return true
    const before = readsOf(text, was, then)
    const after = readsOf(fileFormulaAt(state, sheetId, row, column) ?? '', place, now)
    return (
      !before ||
      before.length !== after?.length ||
      !before.every((read, index) => readsTheSame(read, after[index]!))
    )
  }
  function overtaken(place: Place): boolean {
    const { columns, verdicts } = gridOf(place.sheetId) ?? NO_GRID
    const at = place.row * columns + place.column
    if (verdicts[at] === FORMULA) {
      // for formulas that read each other
      verdicts[at] = OVERTAKEN
      if (!decide(place)) verdicts[at] = CURRENT
    }
    return verdicts[at] !== CURRENT
  }
  return (place: Place) => {
    try {
      return overtaken(place)
    } catch (error) {
      // too long a chain of formulas
      if (error instanceof RangeError) return true
      throw error
    }
  }
}

/** The held formulas: where those stand whose value the save keeps, and how many have a value that
 *  an edit has overtaken. */
export function heldFormulas(
  runtime: UniverRuntime | null,
  state: LazyWorkbookState,
): { current: NonNullable<WorkbookSaveRequest['heldCells']>; overtaken: number } {
  const current: NonNullable<WorkbookSaveRequest['heldCells']> = []
  let overtaken = 0
  // a large workbook holds every formula, also those whose value an edit has changed
  if (!runtime || !state.formulaMode || !state.flags.preloadComplete) return { current, overtaken }
  let isOvertaken: ReturnType<typeof overtakenValues> | undefined
  for (const sheet of runtime.univerAPI.getActiveWorkbook()?.getSheets() ?? []) {
    const sheetId = sheet.getSheetId()
    const cells = sheet.getSheet().getCellMatrix()
    cells.forValue((row, column, cell) => {
      // the results of an array go with its formula
      if (!isHeld(cell) || fileFormulaAt(state, sheetId, row, column) === undefined) return
      isOvertaken ??= overtakenValues(runtime, state)
      if (isOvertaken({ sheetId, row, column })) overtaken += 1
      else current.push({ sheetId, ...cellArea(row, column) })
    })
  }
  return { current, overtaken }
}
