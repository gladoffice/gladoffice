// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md → Formula results in
// the saved file): the last step of an edited xlsx save. One rule: the save never writes a
// value it is not sure equals Excel's.
// - A workbook without array or data-table formulas, saved without the editor's fallback
//   recalculation: each formula the save may have changed (stale-formulas.ts), and each
//   without a stored value, gets the engine's result (IronCalc) as its cached <v>, so
//   readers without a formula engine (previews, openpyxl, pandas) see values; every other
//   formula keeps its stored value as written.
// - Any other workbook (an array or data-table formula, fallback recalculation, a 1904
//   workbook, a recovery capture, the engine unable to import it): no result is written;
//   each formula the save may have changed loses its stored value, and the save's
//   fullCalcOnLoad leaves it to Excel. Untouched formulas keep theirs as written.
// Best effort: when the workbook cannot be indexed (too large, too slow), the formulas the
// fallback recalculation computed lose their stored value; any other failure returns the
// saved bytes as they were. Excel recalculates on open in any case.
import type { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import {
  planCellEditsToXlsx,
  type FormulaCachedValue,
  type SheetFormulaValues,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-core'
import {
  cellKey,
  closureFetchRanges,
  usesLocaleDependentFunction,
} from '../renderer/formula-closure'
import { applyBrowserPlan, browserEntrySource } from './archive-source'
import { staleFormulaCells, type ChangedArea, type ChangedCells } from './stale-formulas'

/** A larger workbook skips the pass: the engine indexes and imports it for many seconds
 * (2.7 MB with 50,000 formulas: 26 s), and its model takes gigabytes in the worker. */
const FORMULA_CACHE_MAX_BYTES = 2_000_000
const FORMULA_CACHE_MAX_FORMULAS = 50_000
const INDEXING_DEADLINE_MS = 20_000

/** Results the engine cannot give: a function it lacks, its own failures. */
const ENGINE_GAPS = new Set(['#NAME?', '#ERROR!', '#N/IMPL!'])

type Client = Pick<
  XlsxWorkerClient,
  | 'archiveManifest'
  | 'readEntries'
  | 'readSheetRows'
  | 'scanEntries'
  | 'saveArchive'
  | 'open'
  | 'close'
  | 'readFormulaCells'
  | 'recalcCells'
>

interface StoredFormula {
  row: number
  column: number
  formula?: string
  arrayRef?: string
  value?: string | number | boolean | null
}

interface EngineCell {
  row: number
  column: number
  formatted: string
  number?: number
  boolean?: boolean
  isError?: boolean
  isFormula: boolean
}

/** A formula cell the editor's fallback recalculation computed. */
export interface FallbackCell {
  readonly sheetName: string
  readonly row: number
  readonly column: number
}

interface FormulaCacheOptions {
  readonly name: string
  readonly date1904?: boolean | undefined
  /** what the save changed (`changedCells`), or 'all' when it cannot say */
  readonly changed: ChangedCells
  /** the cells the editor's fallback recalculation computed: their values are never
   * written, and with it the workbook gets no recalculated value at all */
  readonly fallback?: readonly FallbackCell[]
  /** false for a recovery capture, which runs no engine */
  readonly engine?: boolean
  /** called after each finished step, so a long save keeps the shell's timeout alive */
  readonly progress?: () => void
}

/** The saved bytes with the pass's results written (spreadsheet.md, the rule above). */
export async function cacheFormulaResults(
  client: Client,
  bytes: Uint8Array,
  options: FormulaCacheOptions,
): Promise<Uint8Array> {
  let values: SheetFormulaValues[]
  try {
    values = await computeFormulaResults(client, bytes, options)
  } catch {
    values = forgetFallback(options.fallback)
  }
  if (values.length === 0) return bytes
  try {
    const source = await browserEntrySource(client, bytes)
    await source.prepareRows?.(
      new Map(values.map((sheet) => [sheet.sheetName, sheet.cells.map((cell) => cell.row + 1)])),
    )
    // The gateway loads the sheets an edit or a structural journal names; an empty
    // journal per sheet loads it for the cached values alone.
    const plan = await planCellEditsToXlsx(
      source,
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
      [],
      [],
      [],
      [],
      [],
      [],
      [],
      values,
    )
    options.progress?.()
    const cached = await applyBrowserPlan(client, bytes, source.finishPlan?.(plan) ?? plan)
    options.progress?.()
    return cached
  } catch {
    return bytes
  }
}

/**
 * Per sheet, the formula cells the pass rewrites: the engine's result, or null for no
 * stored value (the rule above). Throws when the workbook cannot be opened.
 */
export async function computeFormulaResults(
  client: Client,
  bytes: Uint8Array,
  options: FormulaCacheOptions,
): Promise<SheetFormulaValues[]> {
  if (bytes.byteLength > FORMULA_CACHE_MAX_BYTES) return forgetFallback(options.fallback)
  type Opened = { sessionId: string; sheets: { id: string; name: string; chartSheet?: boolean }[] }
  const opened = await client.open<Opened>(bytes, options.name, 'en')
  try {
    const sheets: { name: string; formulas: StoredFormula[] }[] = []
    let total = 0
    for (const sheet of opened.sheets) {
      if (sheet.chartSheet) continue
      const formulas = await storedFormulas(client, opened.sessionId, sheet.id)
      if (formulas === null || (total += formulas.length) > FORMULA_CACHE_MAX_FORMULAS)
        return forgetFallback(options.fallback)
      if (formulas.length > 0) sheets.push({ name: sheet.name, formulas })
      options.progress?.()
    }
    options.progress?.()
    // a data table's results are no formula cells of the index: what reads them cannot be
    // traced, so every formula counts as changed, and nothing is computed
    const dataTables = await holdsDataTable(client, bytes)
    const stale = staleFormulaCells(sheets, dataTables ? 'all' : options.changed)
    const computes =
      options.engine !== false &&
      !dataTables &&
      !options.date1904 &&
      (options.fallback?.length ?? 0) === 0 &&
      !sheets.some((sheet) => sheet.formulas.some((cell) => cell.arrayRef))
    if (computes) {
      const results = await engineResults(client, opened.sessionId, sheets, stale, options)
      if (results !== null) return results
    }
    // nothing computed: each formula the save may have changed loses its stored value
    return sheets.flatMap((sheet) => {
      const keys = stale.get(sheet.name)
      const cells = sheet.formulas
        .filter(
          (cell) =>
            !cell.arrayRef &&
            keys?.has(cellKey(cell.row, cell.column)) &&
            cell.value !== null &&
            cell.value !== undefined,
        )
        .map((cell) => ({ row: cell.row, column: cell.column, value: null }))
      return cells.length > 0 ? [{ sheetName: sheet.name, cells }] : []
    })
  } finally {
    await client.close(opened.sessionId).catch(() => undefined)
  }
}

/** A `t` attribute spelt `dataTable` in either quote style, or with a character reference
 * in it (which could spell it): counted as a data table. */
const DATA_TABLE = /\st\s*=\s*(["'])(?:dataTable|[^"']*&)[^"']*\1/

/** Whether a worksheet holds a data-table formula, read one part at a time. */
async function holdsDataTable(client: Client, bytes: Uint8Array): Promise<boolean> {
  const worksheets = (await client.archiveManifest(bytes))
    .map((entry) => entry.name)
    .filter((name) => /^xl\/worksheets\/[^/]+\.xml$/i.test(name))
  const decoder = new TextDecoder()
  for (const name of worksheets)
    for (const entry of await client.readEntries(bytes, [name]))
      if (DATA_TABLE.test(decoder.decode(entry.bytes))) return true
  return false
}

/** The fallback recalculation's cells without their stored value: where the save cannot
 * trace its changes, none of them can be trusted. */
function forgetFallback(fallback: readonly FallbackCell[] = []): SheetFormulaValues[] {
  const bySheet = new Map<string, SheetFormulaValues['cells'][number][]>()
  for (const cell of fallback) {
    if (!bySheet.has(cell.sheetName)) bySheet.set(cell.sheetName, [])
    bySheet.get(cell.sheetName)!.push({ row: cell.row, column: cell.column, value: null })
  }
  return [...bySheet].map(([sheetName, cells]) => ({ sheetName, cells }))
}

/**
 * The engine's results for the formulas the save may have changed and those without a
 * stored value, where they differ from it. A formula the engine cannot give a result for
 * (a function it lacks, a locale-bound one) and every formula reading it get none: Excel's
 * value of it is not the engine's (`IFERROR(X,0)` over a function the engine lacks), so
 * those the save may have changed lose their stored value. Null when the engine cannot
 * evaluate the workbook (it then gets the no-result rule).
 */
async function engineResults(
  client: Client,
  sessionId: string,
  sheets: readonly { name: string; formulas: StoredFormula[] }[],
  stale: ReadonlyMap<string, ReadonlySet<number>>,
  options: FormulaCacheOptions,
): Promise<SheetFormulaValues[] | null> {
  const results = new Map<string, Map<number, FormulaCachedValue | undefined>>()
  const gaps: ChangedArea[] = []
  try {
    for (const sheet of sheets) {
      const stored = new Map(sheet.formulas.map((cell) => [cellKey(cell.row, cell.column), cell]))
      const values = new Map<number, FormulaCachedValue | undefined>()
      // one band per request: a read is capped at 20,000 cells
      for (const range of closureFetchRanges(new Set(stored.keys()))) {
        const result = await client.recalcCells<{ cells: EngineCell[] }>({
          sessionId,
          edits: [],
          reads: [{ sheet: sheet.name, range }],
        })
        for (const cell of result.cells) {
          const key = cellKey(cell.row, cell.column)
          const formula = stored.get(key)
          if (!formula || !cell.isFormula) continue
          const value = engineValue(cell, formula.formula)
          values.set(key, value)
          if (value === undefined)
            gaps.push({
              sheet: sheet.name,
              startRow: cell.row,
              endRow: cell.row,
              startColumn: cell.column,
              endColumn: cell.column,
            })
        }
        options.progress?.()
      }
      results.set(sheet.name, values)
    }
  } catch {
    return null
  }
  const tainted = staleFormulaCells(sheets, gaps)
  const out: SheetFormulaValues[] = []
  for (const sheet of sheets) {
    const keys = stale.get(sheet.name)
    const taint = tainted.get(sheet.name)
    const values = results.get(sheet.name)
    const changed: { row: number; column: number; value: FormulaCachedValue }[] = []
    for (const cell of sheet.formulas) {
      const key = cellKey(cell.row, cell.column)
      const hasStored = cell.value !== null && cell.value !== undefined
      if (hasStored && !keys?.has(key)) continue
      const value = taint?.has(key) ? undefined : values?.get(key)
      if (value === undefined) {
        if (hasStored) changed.push({ row: cell.row, column: cell.column, value: null })
      } else if (!sameValue(cell.value, value)) {
        changed.push({ row: cell.row, column: cell.column, value })
      }
    }
    if (changed.length > 0) out.push({ sheetName: sheet.name, cells: changed })
  }
  return out
}

/** Every formula cell of a sheet once the engine has indexed it; null when it gives up. */
async function storedFormulas(
  client: Client,
  sessionId: string,
  sheetId: string,
): Promise<StoredFormula[] | null> {
  const deadline = Date.now() + INDEXING_DEADLINE_MS
  for (;;) {
    const result = await client.readFormulaCells<{
      cells: StoredFormula[]
      indexingComplete: boolean
      truncated: boolean
    }>({ sessionId, sheetId })
    if (result.truncated) return null
    if (result.indexingComplete) return result.cells.filter((cell) => cell.formula)
    if (Date.now() > deadline) return null
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/** The result to cache, or undefined when the engine cannot give one. */
function engineValue(
  cell: EngineCell,
  formula: string | undefined,
): FormulaCachedValue | undefined {
  if (ENGINE_GAPS.has(cell.formatted)) return undefined
  if (formula && (formula.includes('__xludf.') || usesLocaleDependentFunction(formula)))
    return undefined
  if (cell.isError) return { error: cell.formatted }
  if (cell.boolean !== undefined) return cell.boolean
  // Excel keeps 15 significant digits: 883.6, not 883.6000000000004
  if (cell.number !== undefined) return Number(cell.number.toPrecision(15))
  return cell.formatted === '' ? null : cell.formatted
}

function sameValue(
  stored: string | number | boolean | null | undefined,
  value: FormulaCachedValue,
): boolean {
  if (value === null) return stored === null || stored === undefined || stored === ''
  if (typeof value === 'object') return stored === value.error
  if (typeof value === 'number' && typeof stored === 'number') {
    return Math.abs(stored - value) <= 1e-14 * Math.max(Math.abs(stored), Math.abs(value))
  }
  return stored === value
}
