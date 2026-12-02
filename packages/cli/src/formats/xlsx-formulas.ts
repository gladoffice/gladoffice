// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Formulas: stored formula cells, evaluating them and recalculating ranges (xlsx.ts).
import type {
  SheetFormulaValues,
  SheetStructuralOps,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetEditPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { spillsDynamicArray } from '@gladoffice/xlsx-gateway/gateway/future-functions'
import { cellKey, type FormulaCell, type SheetCell } from './formula-dependents'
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
export const list = (cells: readonly string[]) =>
  cells.slice(0, 3).join(', ') + (cells.length > 3 ? ', …' : '')

/**
 * Inserting, removing or moving rows and columns, or removing a sheet, changes what
 * references point at in ways the formula text does not show: every
 * unsupported formula is then treated as changed.
 */
export function movesValues(
  structuralOps: readonly SheetStructuralOps[],
  plan?: SheetEditPlan,
): boolean {
  return (
    (plan?.removals.length ?? 0) > 0 ||
    structuralOps.some((s) =>
      s.ops.some((op) =>
        ['insert-rows', 'insert-cols', 'remove-rows', 'remove-cols', 'move-rows'].includes(op.kind),
      ),
    )
  )
}

/** A formula cell with the result the file stores for it (an error as its text, `#VALUE!`). */
export interface StoredFormulaCell extends FormulaCell {
  stored: Scalar
}

/** Final coordinates, keyed by original sheet name for replaying the gateway save. */
export async function storedFormulaCells(
  path: string,
  renames: Record<string, string>,
): Promise<{ cells: StoredFormulaCell[]; date1904: boolean }> {
  const originalNames = new Map(Object.entries(renames).map(([before, after]) => [after, before]))
  return withOpenWorkbook(path, async (client, wb) => {
    const formulas: StoredFormulaCell[] = []
    for (const sheet of wb.sheets) {
      const deadline = Date.now() + INDEXING_DEADLINE_MS
      let result: FormulaCellsResult
      // the index is built in the background; the list is whole once it completes
      while (
        !(result = (await client.readFormulaCells({
          sessionId: wb.sessionId,
          sheetId: sheet.id,
        })) as FormulaCellsResult).indexingComplete
      ) {
        if (Date.now() > deadline)
          throw new CliError(EXIT.conversion, 'the workbook did not finish indexing in time')
        await new Promise((resolve) => setTimeout(resolve, 400))
      }
      if (result.truncated) throw new Error(`sheet "${sheet.name}" has too many formulas`)
      for (const cell of result.cells) {
        if (cell.formula)
          formulas.push({
            sheetName: originalNames.get(sheet.name) ?? sheet.name,
            row: cell.row,
            column: cell.column,
            formula: cell.formula,
            stored: cell.value ?? null,
          })
      }
    }
    return { cells: formulas, date1904: wb.date1904 === true }
  })
}

interface FormulaCellsResult {
  cells: { row: number; column: number; formula?: string; value?: Scalar }[]
  indexingComplete: boolean
  truncated: boolean
}

export async function evaluateFormulas(
  path: string,
  formulaCells: readonly FormulaCell[],
  renames: Record<string, string>,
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
  // edits carry the file's original sheet names; the written file has the renamed ones
  const wanted = new Set(formulaCells.map(cellKey))
  // a dynamic-array formula reaches the engine as its stored value (xlsx-engine.ts), so the
  // engine has no result of its own for it: it is left uncached and Excel computes it on open
  const spills = new Set(
    formulaCells.filter((cell) => spillsDynamicArray(cell.formula)).map(cellKey),
  )
  const originalName = (written: string) =>
    Object.entries(renames).find(([, after]) => after === written)?.[0] ?? written
  return withSidecar(async (client) => {
    const out: SheetFormulaValues[] = []
    const uncached: SheetCell[] = []
    const unparsed: SheetCell[] = []
    const errorCells: (SheetCell & { error: string })[] = []
    for (const [sheet, cells] of bySheet) {
      const evaluated = await recalcRange(client, path, renames[sheet] ?? sheet, boundingBox(cells))
      const spilling = cells.filter((cell) => spills.has(cellKey(cell)))
      for (const cell of spilling)
        uncached.push({ sheetName: sheet, row: cell.row, column: cell.column })
      const values = evaluated
        .filter((cell) => {
          const key = cellKey({ ...cell, sheetName: originalName(cell.sheet) })
          return wanted.has(key) && !spills.has(key)
        })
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
      for (const cell of spilling) values.push({ row: cell.row, column: cell.column, value: null })
      // the refresh is keyed like the edits, by the file's original sheet name
      if (values.length) out.push({ sheetName: sheet, cells: values })
    }
    return { values: out, uncached, unparsed, errorCells }
  })
}

export interface Bounds {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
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
 * refuses some parts other writers name differently; array formulas reach it as their stored
 * values, XlsxEngineClient.recalcCells), the read keeps the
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

/** What the workbook engine computes for a range of the file on disk, keyed `row|column` (0-based). */
export async function computedValues(
  path: string,
  sheet: string,
  bounds: Bounds,
): Promise<Map<string, { value: Scalar; isError: boolean }>> {
  const out = new Map<string, { value: Scalar; isError: boolean }>()
  await withSidecar(async (client) => {
    for (const cell of await recalcRange(client, path, sheet, bounds)) {
      out.set(`${cell.row}|${cell.column}`, {
        value: cell.number ?? (cell.formatted === '' ? null : cell.formatted),
        isError: cell.isError === true,
      })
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
