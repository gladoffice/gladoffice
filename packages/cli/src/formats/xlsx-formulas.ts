// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Formulas: stored formula cells, evaluating them and recalculating ranges (xlsx.ts).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  applyCellEditsToXlsx,
  type SheetFormulaValues,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetEditPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { extractFunctionNames } from '@gladoffice/sheets-core/formula-functions'
import { encodeXlsxEscapes } from '@gladoffice/xlsx-gateway/gateway/xlsx-escapes'
import { xlsxWasmPath } from '../resources'
import { XlsxEngineClient } from './xlsx-engine'
import { workbookPackage } from './xlsx-package'
import { CliError, EXIT, type Warning } from '../result'
import { formulaReads, type Read } from '@gladoffice/sheets-core/formula-reads'
import { namedFormulas } from '@gladoffice/xlsx-gateway/glad/table-references'
import {
  type Scalar,
  INDEXING_DEADLINE_MS,
  type OpenedWorkbook,
  type RecalcResult,
  blankWorkbook,
  withSidecar,
  withOpenWorkbook,
} from './xlsx'

/**
 * `#NAME?` from the local engine means "a function it does not implement" at
 * least as often as a typo, and `#ERROR!` is the engine's own failure, not an
 * Excel error: neither result is cached. The cell keeps its formula and no
 * <v>, and Excel computes it on open (fullCalcOnLoad).
 */
/** The engine knows the syntax but not the function: Excel computes it on open. */
const UNKNOWN_FUNCTION_RESULT = '#NAME?'
/** The engine could not parse the formula at all — a reference it cannot read, not a missing function. */
export const UNPARSED_RESULT = '#ERROR!'
/** Any other error result is the engine's own, which no file may store. */
const EXCEL_ERRORS = new Set([
  '#NULL!',
  '#DIV/0!',
  '#VALUE!',
  '#REF!',
  '#NUM!',
  '#N/A',
  '#SPILL!',
  '#CALC!',
])
export const list = (cells: readonly string[]) =>
  cells.slice(0, 3).join(', ') + (cells.length > 3 ? ', …' : '')

/** A cell keyed by the workbook's original sheet name, at its final position. */
interface SheetCell {
  sheetName: string
  row: number
  column: number
}

interface FormulaCell extends SheetCell {
  /** formula text as stored in the written file (final sheet names) */
  formula: string
}

const cellKey = (c: SheetCell) => `${c.sheetName} ${c.row} ${c.column}`

interface FormulaCellsResult {
  /** `arrayRef`: the cell holds an array formula (`<f t="array">`, a dynamic array included) */
  cells: { row: number; column: number; formula?: string; value?: Scalar; arrayRef?: string }[]
  indexingComplete: boolean
  truncated: boolean
}

export const a1 = ({ sheetName, row, column }: SheetCell) =>
  `${sheetName}!${columnLabel(column)}${row + 1}`

/** A sheet's formula cells from the engine's index, built in the background and whole once it completes. */
export async function sheetFormulaCells(
  client: XlsxEngineClient,
  sessionId: string,
  sheet: { id: string; name: string },
): Promise<FormulaCellsResult['cells']> {
  const deadline = Date.now() + INDEXING_DEADLINE_MS
  let result: FormulaCellsResult
  while (
    !(result = (await client.readFormulaCells({
      sessionId,
      sheetId: sheet.id,
    })) as FormulaCellsResult).indexingComplete
  ) {
    if (Date.now() > deadline)
      throw new CliError(EXIT.conversion, 'the workbook did not finish indexing in time')
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  if (result.truncated) throw new Error(`sheet "${sheet.name}" has too many formulas`)
  return result.cells
}

/**
 * The array formula cells (`Sheet!A1`) of an open workbook. The local engine computes no
 * array formula as Excel does (it refuses a legacy one and reads a dynamic one with implicit
 * intersection), so a read of a workbook that holds one recomputes no formula and shows the
 * values the file stores (docs/spec/editors/spreadsheet.md).
 */
export async function arrayFormulaCells(
  client: XlsxEngineClient,
  wb: { sessionId: string; sheets: readonly { id: string; name: string }[] },
): Promise<string[]> {
  const out: string[] = []
  for (const sheet of wb.sheets)
    for (const cell of await checkedFormulaCells(client, wb.sessionId, sheet, out))
      if (cell.arrayRef) out.push(a1({ ...cell, sheetName: sheet.name }))
  return out
}

/**
 * A sheet's formula cells; an index too large or too slow to read may hold array formulas,
 * so it is listed in `arrays` (no recompute, the stored values, the warning), never a failure.
 */
async function checkedFormulaCells(
  client: XlsxEngineClient,
  sessionId: string,
  sheet: { id: string; name: string },
  arrays: string[],
): Promise<FormulaCellsResult['cells']> {
  try {
    return await sheetFormulaCells(client, sessionId, sheet)
  } catch {
    arrays.push(`${sheet.name} (its formulas could not all be checked)`)
    return []
  }
}

/** The warning a read of a workbook with array formulas gives (arrayFormulaCells). */
export function arrayFormulasWarning(cells: readonly string[]): { code: string; message: string } {
  return {
    code: 'array_formulas_not_recomputed',
    message: `the workbook holds array formulas (${list(cells)}), which the local engine does not compute, so no formula result is recalculated: formulas show the values the file stores, and one without a stored value is left empty`,
  }
}

/** The warning a read or export gives whose formulas have no result (recalcRangeForRead). */
export const notEvaluatedWarning = ({ cells, reason }: NotEvaluated): Warning => ({
  code: 'formula_not_evaluated',
  message: `${cells} formula cell${cells === 1 ? ' has' : 's have'} no result here: ${reason}`,
})

export async function evaluateFormulas(
  path: string,
  formulaCells: readonly FormulaCell[],
): Promise<{
  values: SheetFormulaValues[]
  uncached: SheetCell[]
  unparsed: SheetCell[]
  /** every other error result (#REF!, #DIV/0!, #VALUE!, #N/A…), with its text */
  errorCells: (SheetCell & { error: string })[]
}> {
  const bySheet = new Map<string, FormulaCell[]>()
  for (const cell of formulaCells) {
    const cells = bySheet.get(cell.sheetName) ?? []
    cells.push(cell)
    bySheet.set(cell.sheetName, cells)
  }
  // edits and the written file both name sheets by their final names
  const wanted = new Set(formulaCells.map(cellKey))
  return withSidecar(async (client) => {
    const out: SheetFormulaValues[] = []
    const uncached: SheetCell[] = []
    const unparsed: SheetCell[] = []
    const errorCells: (SheetCell & { error: string })[] = []
    for (const [sheet, cells] of bySheet) {
      const evaluated = await recalcCellsAt(client, path, sheet, cells)
      const values = evaluated
        .filter((cell) => wanted.has(cellKey({ ...cell, sheetName: cell.sheet })))
        .map((cell) => {
          // Both leave the cell without a cached value — the file is correct
          // and Excel recomputes on open — but they have different causes and
          // the caller reports them apart.
          if (cell.formatted === UNKNOWN_FUNCTION_RESULT) {
            uncached.push({ sheetName: sheet, row: cell.row, column: cell.column })
            return { row: cell.row, column: cell.column, value: null }
          }
          if (cell.formatted === UNPARSED_RESULT) {
            unparsed.push({ sheetName: sheet, row: cell.row, column: cell.column })
            return { row: cell.row, column: cell.column, value: null }
          }
          if (cell.isError) {
            errorCells.push({
              sheetName: sheet,
              row: cell.row,
              column: cell.column,
              error: cell.formatted,
            })
            return { row: cell.row, column: cell.column, value: { error: cell.formatted } }
          }
          return {
            row: cell.row,
            column: cell.column,
            value: (cell.boolean ??
              cell.number ??
              (cell.formatted === '' ? null : cell.formatted)) as Scalar,
          }
        })
      // the refresh is keyed like the edits, by the file's original sheet name
      if (values.length) out.push({ sheetName: sheet, cells: values })
    }
    return { values: out, uncached, unparsed, errorCells }
  })
}

/**
 * The workbook as a PDF or render shows it (docs/spec/conversions.md, Word and Excel to
 * PDF): every formula the file stores without a value given the engine's value, in memory
 * only, so a workbook saved without values (Formula results in the saved file) prints its
 * results. A stored value is kept, and a result that rests on a formula the engine cannot
 * compute is left out; a workbook with array formulas, one the engine cannot load or a part
 * the save cannot rewrite gives back `bytes` as they are (the editor then shows what the
 * file stores).
 */
export const withEngineValues = async (path: string, bytes: Uint8Array): Promise<Uint8Array> =>
  (await engineValues(path, bytes)).bytes

/** How many formulas of a new workbook got the engine's value, and how many have none. */
export interface EngineValueCounts {
  engine_values: number
  formulas_without_value: number
}

/** `withEngineValues` for a workbook the CLI just made, in memory (spreadsheet.md, A new CLI
 *  workbook has the engine's values). */
export async function fillNewWorkbook(
  bytes: Buffer,
): Promise<{ bytes: Uint8Array; counts?: EngineValueCounts }> {
  const { source } = workbookPackage(bytes)
  let formulas = false
  let escapes = false
  for (const path of await source.paths()) {
    if (!/\/(worksheets\/[^/]+|sharedStrings)\.xml$/.test(path)) continue
    const xml = await source.readText(path)
    // a table of plain cells is not opened once more
    formulas ||= /<f[\s>]/.test(xml)
    // the engine would count with the stored text of such a cell, not with what it shows
    escapes ||= /_x[0-9A-Fa-f]{4}_/.test(xml.replace(/<f[\s>][^<]*/g, ''))
  }
  if (!formulas || !xlsxWasmPath()) return { bytes }
  const { withTempDir } = await import('./gladsheet')
  return withTempDir(async (dir) => {
    const copy = join(dir, 'new.xlsx')
    writeFileSync(copy, bytes)
    const { bytes: filled, missing, given } = await engineValues(copy, bytes, escapes)
    const counts = { engine_values: given, formulas_without_value: missing - given }
    return { bytes: filled, counts }
  })
}

async function engineValues(
  path: string,
  bytes: Uint8Array,
  leave = false,
): Promise<{ bytes: Uint8Array; missing: number; given: number }> {
  let values: SheetFormulaValues[]
  let without = 0
  try {
    values = await withOpenWorkbook(path, async (client, wb) => {
      const missing: CellAt[] = []
      for (const sheet of wb.sheets)
        for (const cell of await sheetFormulaCells(client, wb.sessionId, sheet))
          if (cell.formula !== undefined && cell.value == null)
            missing.push({ sheet: sheet.name, row: cell.row, column: cell.column })
      without = missing.length
      if (!without || leave || (await arrayFormulaCells(client, wb)).length) return []
      const counted = await countedResults(
        client,
        path,
        wb,
        await workbookFormulas(client, wb),
        [],
        noExcelResult,
      )
      const bySheet = new Map<string, SheetFormulaValues['cells'][number][]>()
      for (const { sheet, row, column } of missing) {
        const cell = counted.get(cellAt({ sheet, row, column }))
        if (!cell) continue
        const { formatted } = cell
        const value = cell.isError
          ? { error: formatted }
          : ((cell.boolean ?? cell.number ?? (formatted === '' ? null : formatted)) as Scalar)
        const cells = bySheet.get(sheet) ?? []
        cells.push({ row, column, value })
        bySheet.set(sheet, cells)
      }
      return [...bySheet].map(([sheetName, cells]) => ({ sheetName, cells }))
    })
    if (!values.length) return { bytes, missing: without, given: 0 }
    // the planner loads the sheets an edit or a structural journal names: an empty journal
    // loads each sheet that takes values
    const written = await applyCellEditsToXlsx(
      Buffer.from(bytes),
      [],
      values.map((sheet) => ({ sheetName: sheet.sheetName, ops: [] })),
      [],
      undefined,
      [],
      [],
      [],
      [],
      [],
      null,
      [],
      [],
      values,
    )
    const given = values.reduce(
      (sum, sheet) => sum + sheet.cells.filter(({ value }) => value !== null).length,
      0,
    )
    return { bytes: written.buffer, missing: without, given }
  } catch {
    return { bytes, missing: without, given: 0 }
  }
}

/**
 * The engine's results for formula cells of `sheet` (sheet check, xlsx-check.ts ComputeCells):
 * none in a workbook with array formulas, and none for a function the engine lacks, wherever
 * it stands in the formula (`=IFERROR(NOSUCHFUNCTION(…),0)` answers 0), a reference the engine
 * cannot read or a formula it cannot parse.
 */
export async function computeFormulaCells(
  path: string,
  cellsBySheet: ReadonlyMap<string, readonly { row: number; column: number }[]>,
): Promise<Map<string, Map<string, { isError: boolean; formatted: string } | undefined>>> {
  const out = new Map<string, Map<string, { isError: boolean; formatted: string } | undefined>>()
  // the workbook opens once for every sheet
  await withOpenWorkbook(path, async (client, wb) => {
    if ((await arrayFormulaCells(client, wb)).length) return
    let counted: Awaited<ReturnType<typeof countedResults>>
    try {
      counted = await countedResults(client, path, wb, await workbookFormulas(client, wb))
    } catch (error) {
      // a workbook the formula engine cannot load: its formulas stay not evaluated
      if (/Formula engine import failed/.test(String(error))) return
      throw error
    }
    for (const [sheet, cells] of cellsBySheet)
      out.set(
        sheet,
        new Map(
          cells.map(({ row, column }) => {
            const cell = counted.get(cellAt({ sheet, row, column }))
            const result = cell && { isError: cell.isError === true, formatted: cell.formatted }
            return [`${row}|${column}`, result]
          }),
        ),
      )
  })
  return out
}

interface CellAt {
  sheet: string
  row: number
  column: number
}
type RecalcEdit = CellAt & { input: string }

export const cellAt = ({ sheet, row, column }: CellAt) => `${sheet.toLowerCase()}|${row}|${column}`

export async function workbookFormulas(
  client: XlsxEngineClient,
  wb: OpenedWorkbook,
): Promise<(CellAt & { formula: string })[]> {
  const out: (CellAt & { formula: string })[] = []
  for (const sheet of wb.sheets)
    for (const { row, column, formula } of await sheetFormulaCells(client, wb.sessionId, sheet))
      if (formula) out.push({ sheet: sheet.name, row, column, formula })
  return out
}

/**
 * The functions the engine lacks: `=NAME()` answers `#NAME?`. So does one it has, for arguments it
 * does not take (`AREAS()`), but then `COUNT(NAME())` too, which is 0 for an error. An empty
 * workbook is asked: an edit of the real one has the engine calculate it all again, and once more
 * for the next read without that edit.
 */
async function missingFunctions(
  client: XlsxEngineClient,
  names: readonly string[],
): Promise<Set<string>> {
  if (!names.length) return new Set()
  // these it computes for some arguments only
  const partial = names.filter((name) => name === 'CELL' || name === 'INFO')
  const sheet = 'S'
  const range = { startRow: 0, endRow: 1, startColumn: 0, endColumn: names.length - 1 }
  const edits = names.flatMap((name, column) => [
    { sheet, row: 0, column, input: `=${name}()` },
    { sheet, row: 1, column, input: `=COUNT(${name}())` },
  ])
  const reads = [{ sheet, range }]
  const { withTempDir } = await import('./gladsheet')
  const { cells } = await withTempDir(async (dir) => {
    const path = join(dir, 'functions.xlsx')
    writeFileSync(path, await blankWorkbook(sheet))
    return (await client.recalcCells({ path, edits, reads })) as RecalcResult
  })
  const unknown = cells.filter((c) => c.formatted === UNKNOWN_FUNCTION_RESULT)
  const known = new Set(unknown.filter((c) => c.row > 0).map((c) => c.column))
  return new Set([
    ...partial,
    ...unknown.filter((c) => !known.has(c.column)).map((c) => names[c.column]!),
  ])
}

/**
 * The engine's results that count, by `cellAt`: those that rest on no cell it cannot compute,
 * whatever it answers, as `IFERROR` and the like make a plain value of one. It cannot compute a
 * formula that it does not parse, that has a function it lacks, an escaped text or a reference it
 * cannot read (formulaReads), or that reads such a cell, straight or through others. `formulas` are the whole
 * workbook's, the `edits` applied.
 */
export async function countedResults(
  client: XlsxEngineClient,
  path: string,
  wb: OpenedWorkbook,
  formulas: readonly (CellAt & { formula: string })[],
  edits: readonly RecalcEdit[] = [],
  isGap = (cell: RecalcResult['cells'][number]) => isEngineGap(cell.formatted),
): Promise<Map<string, RecalcResult['cells'][number]>> {
  const results = new Map<string, RecalcResult['cells'][number]>()
  if (!formulas.length) return results
  for (const { name } of wb.sheets) {
    const own = formulas.filter((cell) => cell.sheet === name)
    for (const cell of await recalcCellsAt(client, path, name, own, edits))
      if (!isGap(cell)) results.set(cellAt({ ...cell, sheet: name }), cell)
  }
  const names = [...new Set(formulas.flatMap(({ formula }) => extractFunctionNames(formula)))]
  const missing = await missingFunctions(client, names)

  // the cells without a result that counts: a byte for each row, by sheet and column
  const rows = 1 + formulas.reduce((most, { row }) => Math.max(most, row), 0)
  const gaps = new Map<string, Map<number, Uint8Array>>()
  const drop = (cell: CellAt) => {
    results.delete(cellAt(cell))
    const sheet = cell.sheet.toLowerCase()
    const columns = gaps.get(sheet) ?? new Map<number, Uint8Array>()
    const marks = columns.get(cell.column) ?? new Uint8Array(rows)
    marks[cell.row] = 1
    gaps.set(sheet, columns.set(cell.column, marks))
  }
  const holdsGap = (read: Read) => {
    if (read === 'any') return gaps.size > 0
    const { startRow, endRow, startColumn, endColumn } = read.area
    return [...(gaps.get(read.sheet) ?? [])].some(
      ([column, marks]) =>
        column >= startColumn &&
        column <= endColumn &&
        marks.subarray(startRow, endRow + 1).includes(1),
    )
  }
  const readsOf = formulaReads(wb)
  // what a name calculates reads the cells it is written out with, as for the engine
  const writtenOut = namedFormulas(
    wb.sheets.map(({ name }) => name),
    wb.definedNames ?? [],
  )
  let left = formulas.flatMap((cell) => {
    const computed =
      results.has(cellAt(cell)) &&
      // the engine reads the stored text as it is, its `_xHHHH_` escapes too
      encodeXlsxEscapes(cell.formula) === cell.formula &&
      !extractFunctionNames(cell.formula).some((name) => missing.has(name))
    const reads = computed ? readsOf(writtenOut(cell.formula, cell.sheet), cell.sheet) : undefined
    if (!reads) drop(cell)
    return reads ? [{ ...cell, reads }] : []
  })
  // until a round finds no more, each the other way round: a chain runs down a sheet or up
  for (let before = gaps.size ? Infinity : left.length; left.length < before;) {
    before = left.length
    left = left.reverse().filter((cell) => {
      const rests = cell.reads.some(holdsGap)
      if (rests) drop(cell)
      return !rests
    })
  }
  return results
}

/** A result that no file may store: an engine gap, or an error of the engine's own. */
const noExcelResult = ({ formatted, isError }: RecalcResult['cells'][number]): boolean =>
  isEngineGap(formatted) || (isError === true && !EXCEL_ERRORS.has(formatted))

/** A result that says the engine could not compute the formula, not what the formula gives. */
export const isEngineGap = (formatted: unknown): boolean =>
  ['#CIRC!', UNKNOWN_FUNCTION_RESULT, UNPARSED_RESULT].includes(formatted as string)

/**
 * The engine's results for these cells of a sheet, read as runs of adjacent cells in a row,
 * never the rectangle around them (two cells at A1 and XFD1048576 are two reads), many
 * runs per request and at most RECALC_CELL_CAP cells in each.
 */
async function recalcCellsAt(
  client: XlsxEngineClient,
  path: string,
  sheet: string,
  cells: readonly { row: number; column: number }[],
  edits: readonly RecalcEdit[] = [],
): Promise<RecalcResult['cells']> {
  const results: RecalcResult['cells'] = []
  const runs = rowRuns(cells)
  for (let at = 0; at < runs.length;) {
    const reads: { sheet: string; range: Bounds }[] = []
    for (let size = 0; at < runs.length; at += 1) {
      const run = runs[at]!
      const width = run.endColumn - run.startColumn + 1
      if (reads.length && size + width > RECALC_CELL_CAP) break
      size += width
      reads.push({ sheet, range: run })
    }
    results.push(...((await client.recalcCells({ path, edits, reads })) as RecalcResult).cells)
  }
  return results
}

export interface Bounds {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}

/** The cells as runs of adjacent columns in one row, each a range of at most `cap` cells. */
export function rowRuns(
  cells: readonly { row: number; column: number }[],
  cap = RECALC_CELL_CAP,
): Bounds[] {
  const sorted = [...cells].sort((a, b) => a.row - b.row || a.column - b.column)
  const runs: Bounds[] = []
  for (const { row, column } of sorted) {
    const last = runs.at(-1)
    if (
      last &&
      last.startRow === row &&
      column <= last.endColumn + 1 &&
      column - last.startColumn < cap
    )
      last.endColumn = Math.max(last.endColumn, column)
    else runs.push({ startRow: row, endRow: row, startColumn: column, endColumn: column })
  }
  return runs
}

export function boundingBox(cells: readonly { row: number; column: number }[]): Bounds {
  // a loop, not Math.min(...spread): a large uncached window would overflow the call stack
  const box = { startRow: Infinity, endRow: -Infinity, startColumn: Infinity, endColumn: -Infinity }
  for (const c of cells) {
    if (c.row < box.startRow) box.startRow = c.row
    if (c.row > box.endRow) box.endRow = c.row
    if (c.column < box.startColumn) box.startColumn = c.column
    if (c.column > box.endColumn) box.endColumn = c.column
  }
  return box
}

/** The sidecar rejects a recalc read above this many cells per request (recalc.rs MAX_RECALC_READ_CELLS). */
export const RECALC_CELL_CAP = 20_000

/** Splits a rectangle into row (and, for very wide ranges, column) bands that each fit the cap. */
export function recalcBands(bounds: Bounds, cap = RECALC_CELL_CAP): Bounds[] {
  const width = bounds.endColumn - bounds.startColumn + 1
  const bands: Bounds[] = []
  const colStep = Math.min(width, cap)
  for (let c0 = bounds.startColumn; c0 <= bounds.endColumn; c0 += colStep) {
    const c1 = Math.min(bounds.endColumn, c0 + colStep - 1)
    const rowStep = Math.max(1, Math.floor(cap / (c1 - c0 + 1)))
    for (let r0 = bounds.startRow; r0 <= bounds.endRow; r0 += rowStep) {
      bands.push({
        startRow: r0,
        endRow: Math.min(bounds.endRow, r0 + rowStep - 1),
        startColumn: c0,
        endColumn: c1,
      })
    }
  }
  return bands
}

export async function recalcRange(
  client: XlsxEngineClient,
  path: string,
  sheet: string,
  bounds: Bounds,
): Promise<RecalcResult['cells']> {
  const cells: RecalcResult['cells'] = []
  // one band per request: the recalc worker is single-flight
  for (const range of recalcBands(bounds)) {
    const r = (await client.recalcCells({
      path,
      edits: [],
      reads: [{ sheet, range }],
    })) as RecalcResult
    cells.push(...r.cells)
  }
  return cells
}

/** Formulas a read left without a value, and why: the formula engine could not load the workbook. */
export interface NotEvaluated {
  cells: number
  reason: string
}

/**
 * recalcRange for a read: when the formula engine cannot load the workbook at all (IronCalc
 * refuses array formulas and some parts other writers name differently), the read keeps the
 * file's cached values and reports the formulas it could not evaluate instead of failing.
 */
export async function recalcRangeForRead(
  client: XlsxEngineClient,
  path: string,
  sheet: string,
  bounds: Bounds,
  count: number,
): Promise<{ cells: RecalcResult['cells']; notEvaluated?: NotEvaluated }> {
  try {
    return { cells: await recalcRange(client, path, sheet, bounds) }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const loadFailed = /Formula engine import failed: (.*)/.exec(message)
    if (!loadFailed) throw error
    return {
      cells: [],
      notEvaluated: {
        cells: count,
        reason: `the formula engine cannot load this workbook (${loadFailed[1]}); these formulas have no cached value and are left empty; the app or Excel calculates them`,
      },
    }
  }
}

/**
 * `computedValues` for one op: its refusal of a workbook with array formulas (detail
 * `arrayFormulas`) becomes that op's own rejection, its index pinned, so best-effort goes on
 * with the other ops.
 */
export async function computedForOp<T>(
  values: Promise<T>,
  reject: (message: string) => never,
): Promise<T> {
  try {
    return await values
  } catch (err) {
    if (refusesArrays(err)) return reject(err.message)
    throw err
  }
}

/** The refusal `computedValues` gives a workbook with array formulas. */
const refusesArrays = (err: unknown): err is CliError =>
  err instanceof CliError && Array.isArray(err.detail?.arrayFormulas)

/** What the workbook engine computes for a range of the file on disk, keyed `row|column` (0-based). */
export async function computedValues(
  path: string,
  sheet: string,
  bounds: Bounds,
): Promise<Map<string, { value: Scalar; isError: boolean }>> {
  const out = new Map<string, { value: Scalar; isError: boolean }>()
  await withOpenWorkbook(path, async (client, wb) => {
    const arrays = await arrayFormulaCells(client, wb)
    if (arrays.length)
      throw new CliError(
        EXIT.usage,
        `the workbook holds array formulas (${list(arrays)}), which the local engine does not compute; convert or sort by these formula results in Excel`,
        { arrayFormulas: arrays },
        { reason: 'unsupported' },
      )
    const counted = await countedResults(client, path, wb, await workbookFormulas(client, wb))
    for (const cell of await recalcRange(client, path, sheet, bounds)) {
      const { row, column, formatted, isFormula } = cell
      out.set(
        `${row}|${column}`,
        isFormula && !counted.has(cellAt({ sheet, row, column }))
          ? { value: UNKNOWN_FUNCTION_RESULT, isError: true }
          : {
              value: cell.number ?? (formatted === '' ? null : formatted),
              isError: cell.isError === true,
            },
      )
    }
  })
  return out
}

/** Multi-sheet plan for a fresh workbook whose blank already carries `first`. */
export function additionPlan(first: string, others: readonly string[]): SheetEditPlan | undefined {
  if (others.length === 0) return undefined
  return {
    renames: [],
    additions: others.map((name) => ({ name })),
    removals: [],
    order: [first, ...others],
  }
}
