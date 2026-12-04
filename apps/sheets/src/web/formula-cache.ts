// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors.md → Formula results in the saved
// file): the last step of an edited xlsx save evaluates every formula cell of the saved
// bytes in the worker's formula engine (IronCalc) and writes each result the engine can
// give into the cell's cached <v>, keeping the formula, so readers without a formula
// engine (previews, viewers, openpyxl, pandas) see values. Best effort: any failure
// returns the saved bytes as they were; Excel recalculates on open in any case.
import type { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { arrayFormulasAsValues } from '@gladoffice/sheets-core/array-formulas'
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
import { worksheetPaths } from './streaming-save'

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

interface FormulaCacheOptions {
  readonly name: string
  readonly date1904?: boolean | undefined
  /** the bytes the save started from: untouched formulas keep their stored values */
  readonly original?: Uint8Array | undefined
  /** called after each finished step, so a long save keeps the shell's timeout alive */
  readonly progress?: () => void
}

/** The saved bytes with every formula result the engine can give as the cell's <v>. */
export async function cacheFormulaResults(
  client: Client,
  bytes: Uint8Array,
  options: FormulaCacheOptions,
): Promise<Uint8Array> {
  try {
    const values = await computeFormulaResults(client, bytes, options)
    if (values.length === 0) return bytes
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
 * Per sheet, the formula cells whose engine result differs from the stored <v>, with
 * that result. With `original` (the bytes the save started from), a stored value is
 * replaced only when the save changed the engine's result for that formula: where the
 * engine and Excel disagree on an untouched formula (a function the engine gets wrong),
 * Excel's value stays. Empty when the workbook is out of scope (1904 dates, too large)
 * or nothing changed. Throws when the engine cannot import the workbook.
 */
export async function computeFormulaResults(
  client: Client,
  bytes: Uint8Array,
  options: FormulaCacheOptions,
): Promise<SheetFormulaValues[]> {
  if (options.date1904 || bytes.byteLength > FORMULA_CACHE_MAX_BYTES) return []
  const saved = await evaluateWorkbook(client, bytes, options, true)
  if (saved === null) return []
  // The bytes the save started from matter only where a stored value would be replaced.
  const replaces = [...saved.values()].some((cells) =>
    [...cells.values()].some(
      ({ stored, value }) =>
        value !== undefined &&
        stored.value !== null &&
        stored.value !== undefined &&
        !sameValue(stored.value, value),
    ),
  )
  const original =
    options.original === undefined || !replaces
      ? null
      : await evaluateWorkbook(client, options.original, options, false).catch(() => null)
  const out: SheetFormulaValues[] = []
  for (const [sheetName, cells] of saved) {
    const before = original?.get(sheetName)
    const changed: { row: number; column: number; value: FormulaCachedValue }[] = []
    for (const [key, cell] of cells) {
      const { stored, value } = cell
      if (value === undefined || sameValue(stored.value, value)) continue
      const was = before?.get(key)
      const hasStored = stored.value !== null && stored.value !== undefined
      if (
        hasStored &&
        was !== undefined &&
        was.stored.formula === stored.formula &&
        was.value !== undefined &&
        sameResult(was.value, value)
      )
        continue
      changed.push({ row: stored.row, column: stored.column, value })
    }
    if (changed.length > 0) out.push({ sheetName, cells: changed })
  }
  return out
}

type Evaluated = Map<
  string,
  Map<number, { stored: StoredFormula; value: FormulaCachedValue | undefined }>
>

/**
 * Whether the saved workbook may hold an array formula without a result: then no formula
 * it feeds has a result anyone can trust (`IFERROR(A1,42)` over a `SEQUENCE` the
 * engine does not compute), so the save writes none of the fallback recalculation's values
 * (bridge.ts). A sheet whose formulas cannot all be listed may hold one.
 */
export async function holdsUncachedArray(
  client: Client,
  bytes: Uint8Array,
  name: string,
): Promise<boolean> {
  type Opened = { sessionId: string; sheets: { id: string; chartSheet?: boolean }[] }
  let opened: Opened
  try {
    opened = await client.open<Opened>(bytes, name, 'en')
  } catch {
    return true
  }
  try {
    for (const sheet of opened.sheets) {
      if (sheet.chartSheet) continue
      const formulas = await storedFormulas(client, opened.sessionId, sheet.id)
      if (formulas === null || formulas.some(uncachedArray)) return true
    }
    return false
  } catch {
    return true
  } finally {
    await client.close(opened.sessionId).catch(() => undefined)
  }
}

/** An array formula saved without a result (the index reads `<v/>` of a non-text type and
 * an absent `<v>` alike as no value). */
const uncachedArray = (cell: StoredFormula) =>
  cell.arrayRef !== undefined && (cell.value === null || cell.value === undefined)

/** Every formula cell the engine evaluates, by sheet name; null when out of scope, or with
 * `refuseUncachedArrays` when an array formula holds no result. */
async function evaluateWorkbook(
  client: Client,
  bytes: Uint8Array,
  options: FormulaCacheOptions,
  refuseUncachedArrays: boolean,
): Promise<Evaluated | null> {
  type Opened = { sessionId: string; sheets: { id: string; name: string; chartSheet?: boolean }[] }
  const sessions: string[] = []
  const openSession = async (data: Uint8Array) => {
    const opened = await client.open<Opened>(data, options.name, 'en')
    sessions.push(opened.sessionId)
    return opened
  }
  try {
    const opened = await openSession(bytes)
    const sheets: { name: string; formulas: StoredFormula[] }[] = []
    let total = 0
    for (const sheet of opened.sheets) {
      if (sheet.chartSheet) continue
      const formulas = await storedFormulas(client, opened.sessionId, sheet.id)
      if (formulas === null || (total += formulas.length) > FORMULA_CACHE_MAX_FORMULAS) return null
      if (formulas.length > 0) sheets.push({ name: sheet.name, formulas })
    }
    const out: Evaluated = new Map()
    if (sheets.length === 0) return out
    // An array formula saved without a result would read as #NAME?, and a formula over it
    // could still give a plausible value (`IFERROR(A1,42)`): no result is cached, and the
    // save's fullCalcOnLoad leaves every one to Excel. The original is still evaluated: its
    // results are what keep untouched formulas' stored values.
    if (refuseUncachedArrays && sheets.some((sheet) => sheet.formulas.some(uncachedArray)))
      return null
    options.progress?.()
    // Array formulas keep what they have; the engine reads them as their stored values.
    const arraySheets = sheets.filter((sheet) => sheet.formulas.some((cell) => cell.arrayRef))
    const engine =
      arraySheets.length === 0
        ? opened
        : await openSession(await withArrayFormulasAsValues(client, bytes, arraySheets))
    for (const sheet of sheets) {
      const cells = new Map<
        number,
        { stored: StoredFormula; value: FormulaCachedValue | undefined }
      >()
      for (const stored of sheet.formulas) {
        if (!stored.arrayRef)
          cells.set(cellKey(stored.row, stored.column), { stored, value: undefined })
      }
      // one band per request: a read is capped at 20,000 cells
      for (const range of closureFetchRanges(new Set(cells.keys()))) {
        const result = await client.recalcCells<{ cells: EngineCell[] }>({
          sessionId: engine.sessionId,
          edits: [],
          reads: [{ sheet: sheet.name, range }],
        })
        for (const cell of result.cells) {
          const entry = cells.get(cellKey(cell.row, cell.column))
          if (entry && cell.isFormula) entry.value = engineValue(cell, entry.stored.formula)
        }
        options.progress?.()
      }
      out.set(sheet.name, cells)
    }
    return out
  } finally {
    for (const sessionId of sessions) await client.close(sessionId).catch(() => undefined)
  }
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

/** The result to cache, or undefined when the stored value stays. */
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

/** Two engine results are the same value. */
function sameResult(a: FormulaCachedValue, b: FormulaCachedValue): boolean {
  if (typeof a === 'object' && a !== null) {
    return typeof b === 'object' && b !== null && a.error === b.error
  }
  return sameValue(a, b)
}

/**
 * The bytes the engine evaluates: an array or data-table formula cell becomes its stored
 * value. IronCalc 0.7.1 refuses a workbook with a legacy array formula and evaluates no
 * arrays, so those cells keep what they have and their dependents read Excel's results.
 */
async function withArrayFormulasAsValues(
  client: Client,
  bytes: Uint8Array,
  sheets: readonly { name: string }[],
): Promise<Uint8Array> {
  const paths = await worksheetPaths(await browserEntrySource(client, bytes))
  const names = sheets.flatMap((sheet) => paths.get(sheet.name) ?? [])
  const replacements = (await client.readEntries(bytes, names)).map((entry) => ({
    name: entry.name,
    bytes: new TextEncoder().encode(arrayFormulasAsValues(new TextDecoder().decode(entry.bytes))),
  }))
  return client.saveArchive(bytes, { replacements })
}
