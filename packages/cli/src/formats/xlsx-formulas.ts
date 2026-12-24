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
import { XlsxEngineClient } from './xlsx-engine'
import { CliError, EXIT } from '../result'
import {
  type Scalar,
  INDEXING_DEADLINE_MS,
  type RecalcResult,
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
const UNPARSED_RESULT = '#ERROR!'
/** Any other error result is the engine's own: a part of a function it does not implement. */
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
export interface SheetCell {
  sheetName: string
  row: number
  column: number
}

interface FormulaCell extends SheetCell {
  /** formula text as stored in the written file (final sheet names) */
  formula: string
}

export const cellKey = (c: SheetCell) => `${c.sheetName} ${c.row} ${c.column}`

interface FormulaCellsResult {
  /** `arrayRef`: the cell holds an array formula (`<f t="array">`, a dynamic array included) */
  cells: { row: number; column: number; formula?: string; value?: Scalar; arrayRef?: string }[]
  indexingComplete: boolean
  truncated: boolean
}

const a1 = (sheet: string, cell: { row: number; column: number }) =>
  `${sheet}!${columnLabel(cell.column)}${cell.row + 1}`

/** A sheet's formula cells from the engine's index, built in the background and whole once it completes. */
async function sheetFormulaCells(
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
      if (cell.arrayRef) out.push(a1(sheet.name, cell))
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
 * results. A stored value is kept; a workbook with array formulas, one the engine cannot
 * load or a part the save cannot rewrite gives back `bytes` as they are (the editor then
 * shows what the file stores).
 */
export async function withEngineValues(path: string, bytes: Uint8Array): Promise<Uint8Array> {
  return (await engineValuesFor(path, bytes)).bytes
}

/**
 * A brand-new workbook with the engine's values (spreadsheet.md, A brand-new CLI workbook
 * gets the engine's values): the engine reads a file, so it gets a temporary copy, never
 * the destination.
 */
export async function newWorkbookValues(bytes: Uint8Array) {
  const { withTempDir } = await import('./gladsheet')
  return withTempDir(async (dir) => {
    const copy = join(dir, 'new.xlsx')
    writeFileSync(copy, bytes)
    return engineValuesFor(copy, bytes)
  })
}

/** `withEngineValues`, with how many formulas got a value. */
async function engineValuesFor(
  path: string,
  bytes: Uint8Array,
): Promise<{ bytes: Uint8Array; count: number }> {
  const unchanged = { bytes, count: 0 }
  let values: SheetFormulaValues[]
  try {
    values = await withOpenWorkbook(path, async (client, wb) => {
      const out: SheetFormulaValues[] = []
      if ((await arrayFormulaCells(client, wb)).length) return out
      const formulas: (FormulaCell & { value?: Scalar })[] = []
      for (const sheet of wb.sheets)
        for (const { formula, ...cell } of await sheetFormulaCells(client, wb.sessionId, sheet))
          if (formula !== undefined) formulas.push({ ...cell, formula, sheetName: sheet.name })
      const isMissing = (cell: { value?: Scalar }) => cell.value == null
      if (!formulas.some(isMissing)) return out
      const results: (RecalcResult['cells'][number] & SheetCell)[] = []
      for (const { name } of wb.sheets) {
        const cells = formulas.filter((cell) => cell.sheetName === name)
        for (const cell of await recalcCellsAt(client, path, name, cells))
          results.push({ ...cell, sheetName: name })
      }
      const failed = results.filter(
        (cell) =>
          (cell.isError && !EXCEL_ERRORS.has(cell.formatted)) || isEngineGap(cell.formatted),
      )
      const { engineGaps, gapKey } = await import('./xlsx-engine-gaps')
      const gaps = await engineGaps(client, path, formulas, wb.definedNames ?? [], failed)
      const missing = new Set(formulas.filter(isMissing).map(gapKey))
      for (const { name } of wb.sheets) {
        const cells = results
          .filter((cell) => cell.sheetName === name)
          .filter((cell) => missing.has(gapKey(cell)) && !gaps.has(gapKey(cell)))
          .map((cell) => ({
            row: cell.row,
            column: cell.column,
            value: cell.isError
              ? { error: cell.formatted }
              : ((cell.boolean ??
                  cell.number ??
                  (cell.formatted === '' ? null : cell.formatted)) as Scalar),
          }))
        if (cells.length) out.push({ sheetName: name, cells })
      }
      return out
    })
    if (!values.length) return unchanged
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
    const count = values.reduce((sum, sheet) => sum + sheet.cells.length, 0)
    return { bytes: written.buffer, count }
  } catch {
    return unchanged
  }
}

/**
 * The engine's results for formula cells of `sheet` (sheet check, xlsx-check.ts ComputeCells):
 * none in a workbook with array formulas, and none for a function the engine lacks, wherever
 * it stands in the formula (`=IFERROR(AGGREGATE(…),0)` answers 0), a reference the engine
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
    const read: { formula: string; drop: () => void }[] = []
    for (const [sheet, cells] of cellsBySheet) {
      const wanted = new Set(cells.map((c) => `${c.row}|${c.column}`))
      const results = new Map<string, { isError: boolean; formatted: string } | undefined>()
      out.set(sheet, results)
      let found: RecalcResult['cells']
      try {
        found = await recalcCellsAt(client, path, sheet, cells)
      } catch (error) {
        // a workbook the formula engine cannot load: its formulas stay not evaluated
        if (/Formula engine import failed/.test(String(error))) return
        throw error
      }
      for (const cell of found) {
        const key = `${cell.row}|${cell.column}`
        if (!wanted.has(key)) continue
        results.set(
          key,
          isEngineGap(cell.formatted)
            ? undefined
            : { isError: cell.isError === true, formatted: cell.formatted },
        )
      }
      const source = wb.sheets.find(({ name }) => name === sheet)
      for (const { row, column, formula } of source
        ? await sheetFormulaCells(client, wb.sessionId, source)
        : []) {
        const key = `${row}|${column}`
        if (!formula || !results.get(key)) continue
        read.push({ formula, drop: () => results.set(key, undefined) })
      }
    }
    const [sheet = ''] = cellsBySheet.keys()
    await dropBeyondEngine(client, path, sheet, read)
  })
  return out
}

/** A reference over several sheets (`Jan:Mar!A1`) or into another workbook, which the engine cannot read. */
const UNREAD_REFERENCE =
  /'[^'!]*[:[][^'!]*'!|\[\d+\][^!\s(),]*!|(?<![!\p{L}\p{N}_.$])[\p{L}_][\p{L}\p{N}_.]*:[\p{L}_][\p{L}\p{N}_.]*!/u

/**
 * Drops the results of formulas the engine cannot compute, whatever it answers: `IFERROR` and
 * the like make a plain value of a function it lacks or a reference it cannot read. A function
 * is unknown to it when `=NAME()` in a free row answers `#NAME?`.
 */
export async function dropBeyondEngine(
  client: XlsxEngineClient,
  path: string,
  sheet: string,
  read: readonly { formula: string; drop: () => void }[],
): Promise<void> {
  const names = [...new Set(read.flatMap(({ formula }) => extractFunctionNames(formula)))]
  const row = 1_048_575
  const range = { startRow: row, endRow: row, startColumn: 0, endColumn: names.length - 1 }
  const edits = names.map((name, column) => ({ sheet, row, column, input: `=${name}()` }))
  const { cells } = names.length
    ? ((await client.recalcCells({ path, edits, reads: [{ sheet, range }] })) as RecalcResult)
    : { cells: [] }
  const missing = cells.flatMap((c) =>
    c.formatted === UNKNOWN_FUNCTION_RESULT ? names[c.column]! : [],
  )
  for (const { formula, drop } of read)
    if (
      UNREAD_REFERENCE.test(formula.replace(/"(?:[^"]|"")*"/g, '""')) ||
      extractFunctionNames(formula).some((name) => missing.includes(name))
    )
      drop()
}

/** A result that says the engine could not compute the formula, not what the formula gives. */
export const isEngineGap = (formatted: unknown): boolean =>
  formatted === UNKNOWN_FUNCTION_RESULT || formatted === UNPARSED_RESULT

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
    results.push(...((await client.recalcCells({ path, edits: [], reads })) as RecalcResult).cells)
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

async function recalcRange(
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
    for (const cell of await recalcRange(client, path, sheet, bounds)) {
      out.set(`${cell.row}|${cell.column}`, {
        value: cell.number ?? (cell.formatted === '' ? null : cell.formatted),
        isError: cell.isError === true,
      })
    }
    const source = wb.sheets.find(({ name }) => name === sheet)
    const formulas = source ? await sheetFormulaCells(client, wb.sessionId, source) : []
    const read = formulas.flatMap(({ row, column, formula = '' }) => {
      const key = `${row}|${column}`
      const drop = () => out.set(key, { value: UNKNOWN_FUNCTION_RESULT, isError: true })
      return out.has(key) ? [{ formula, drop }] : []
    })
    await dropBeyondEngine(client, path, sheet, read)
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
