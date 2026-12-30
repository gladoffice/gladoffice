// SPDX-License-Identifier: Apache-2.0
/**
 * The Sheets editor's formula engine and display rules, run without a browser
 * (tools/sheets-fidelity/README.md, `--engine univer`). This file is the entry that `univer.mjs`
 * bundles with esbuild: it imports the editor's own modules by path (apps/sheets/src/renderer),
 * so the harness measures the code the editor runs, not a copy of it.
 *
 * - `recalculate`: Univer's formula engine (`engine-formula`, `sheets`, `sheets-formula`) as the
 *   editor configures it, with its patches that change what a formula computes (RATE, the date
 *   functions and TEXT, MINIFS and MAXIFS, the criteria cache, the lexer with table references, a formula's own row,
 *   CELL("filename"), 3D and union references, `formula-excel-fixes.ts`, `formula-extra-functions.ts`).
 *   A formula the editor keeps the cached value of (a function Univer lacks, an array master with a
 *   cache) is installed as that value, as `univer-sync/worksheet-patch.ts` does; the others are
 *   installed with their cached value and recalculated in one forced pass, as the editor does once a
 *   workbook of up to FORMULA_MODE_MAX_CELLS cells has loaded (`formula-stream-hold.ts`). A result
 *   that is an error shows the cached value instead (`formula-cached-fallback.ts`).
 * - `editorText`: the text the grid shows for a value, Univer's number-format pass
 *   (`@univerjs/sheets-numfmt`) followed by the editor's fixes (`numfmt-fix.ts`). What depends on
 *   the drawn width (the General digit budget, `####`, `*` fill) is not applied.
 */
import {
  CellValueType,
  ICommandService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
  isDefaultFormat,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import '@univerjs/sheets/facade'
import {
  ERROR_TYPE_SET,
  FormulaExecutedStateType,
  IFunctionService,
  UniverFormulaEnginePlugin,
} from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import { getPatternPreviewIgnoreGeneral } from '@univerjs/sheets-numfmt'
import { FORMULA_MODE_MAX_CELLS } from '../../apps/sheets/src/renderer/app-constants'
import { installCellFilenameFunction } from '../../apps/sheets/src/renderer/cell-function'
import { installCriteriaCompareCacheFix } from '../../apps/sheets/src/renderer/criteria-compare-cache'
import { installDateFunctions } from '../../apps/sheets/src/renderer/formula-functions'
import { installSheetRangeReferences } from '../../apps/sheets/src/renderer/formula-3d-reference'
import { installFormulaExcelFixes } from '../../apps/sheets/src/renderer/formula-excel-fixes'
import { installExtraFunctions } from '../../apps/sheets/src/renderer/formula-extra-functions'
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import {
  MINIMUM_SHEET_COLUMN_COUNT,
  MINIMUM_SHEET_ROW_COUNT,
} from '../../apps/sheets/src/renderer/univer-sync/load'
import { isPlainArithmeticFormula } from '../../apps/sheets/src/renderer/formula-cached-fallback'
import { installFormulaLexerFix } from '../../apps/sheets/src/renderer/formula-lexer-fix'
import { installFormulaParser } from '../../apps/sheets/src/renderer/formula-parser'
import { createEditJournal } from '../../apps/sheets/src/renderer/edit-journal'
import { installFormulaResults } from '../../apps/sheets/src/renderer/formula-null-result'
import { installIfsEmptySetFix } from '../../apps/sheets/src/renderer/ifs-empty-set'
import { installRateFallback } from '../../apps/sheets/src/renderer/rate-function'
import { readTables } from '../../apps/sheets/src/renderer/table-references'
import {
  formatForMeasure,
  formatGeneral,
  fixFormattedValue,
} from '../../apps/sheets/src/renderer/numfmt-fix'
import { isCalendarDatePattern } from '@gladoffice/sheets-core/number-format'
import {
  cachedFormulaCellData,
  formulaCellKeepsCache,
  hasUsableCachedValue,
} from '../../apps/sheets/src/renderer/univer-sync/formula-cache'
import { applyDefinedNames } from '../../apps/sheets/src/renderer/univer-sync/names-notes'
import { storeFormulaText } from '../../apps/sheets/src/renderer/univer-sync/recalc'

export { FORMULA_MODE_MAX_CELLS }

const TRIGGER_START = 'formula.mutation.set-trigger-formula-calculation-start'
const NOTIFICATION = 'formula.mutation.set-formula-calculation-notification'
const SETTLE_MS = 150
/** workbooks recalculated so far by this process */
let runs = 0

/** Univer's own locale tag for the number-format pass (what `LocaleService.getCurrentLocale()` says for en-US). */
const NUMFMT_LOCALE = LocaleType.EN_US

const key = (sheet, row, column) => `${sheet}\u0000${row}\u0000${column}`

/** How the editor installs a value from the file. */
function plainCell(value) {
  if (typeof value === 'boolean') return { v: value ? 1 : 0, t: CellValueType.BOOLEAN }
  if (typeof value === 'string')
    return value === '' ? { v: null } : { v: value, t: CellValueType.STRING }
  return { v: value ?? null }
}

/** A cell as the editor's engine reports it: what `compareFormula` reads. */
function resultOf(raw) {
  const v = raw?.v
  if (typeof v === 'string' && ERROR_TYPE_SET.has(v)) return { formatted: v, isError: true }
  if (raw?.t === CellValueType.BOOLEAN || typeof v === 'boolean')
    return { formatted: v ? 'TRUE' : 'FALSE', boolean: v === true || v === 1, isError: false }
  if (typeof v === 'number') return { formatted: String(v), number: v, isError: false }
  if (v === null || v === undefined) return { formatted: '', isError: false }
  return { formatted: String(v), isError: false }
}

function waitForCalculation(commandService, timeoutMs) {
  return new Promise((resolve, reject) => {
    let timer = null
    const done = (state) => {
      subscription.dispose()
      clearTimeout(deadline)
      clearTimeout(timer)
      resolve(state)
    }
    const deadline = setTimeout(() => {
      subscription.dispose()
      clearTimeout(timer)
      reject(new Error(`Univer's calculation did not finish in ${timeoutMs} ms`))
    }, timeoutMs)
    const subscription = commandService.onCommandExecuted((command) => {
      if (command.id !== NOTIFICATION) return
      const state = command.params?.functionsExecutedState
      // a later cycle may follow a finished one (the dependents of a changed cell): settle first
      clearTimeout(timer)
      if (
        state === FormulaExecutedStateType.SUCCESS ||
        state === FormulaExecutedStateType.NOT_EXECUTED
      )
        timer = setTimeout(() => done(state), SETTLE_MS)
      else if (state === FormulaExecutedStateType.STOP_EXECUTION) done(state)
    })
  })
}

/**
 * Recalculates the formula cells of a workbook as the editor does on open.
 * `sheets`: `[{ name, hiddenRows?, tables?, pivots?, cells: [{ row, column, value, formula?, arrayRef? }] }]`
 * (`value` the file's value or, for a formula, its cached one; `tables` as the engine lists them; `pivots` the XML of each PivotTable
 * part and its cache, `{ table, cache }`); `definedNames`: the engine's `[{ name, formula, sheetIndex? }]`.
 * Resolves with `{ results, kept, unsupported }`: `results` maps a formula cell's key to
 * `{ kind: 'kept' | 'computed', raw, shown }` (`raw` Univer's answer in the engine's shape, `shown`
 * what the editor shows after its cached-value fallback), `unsupported` the functions Univer lacks.
 */
export async function recalculate({
  sheets,
  definedNames = [],
  date1904 = false,
  path = null,
  timeoutMs = 60_000,
}) {
  const univer = new Univer({ logLevel: LogLevel.ERROR, locale: LocaleType.EN_US, locales: {} })
  const patches = []
  // Univer keeps caches keyed by unit and sheet ids: a workbook of its own ids shares none
  const run = ++runs
  const sheetOrder = sheets.map((_, index) => `sheet-${run}-${index}`)
  // what the editor knows of an opened file that nobody has edited
  const state = {
    file: {
      definedNames,
      sheets: sheets.map(({ name, tables = [] }, index) => ({
        id: sheetOrder[index],
        name,
        tables,
      })),
    },
    editJournal: createEditJournal(),
    formulaText: new Map(),
    arrayFormulas: new Map(),
    uninstalledDefinedNames: new Set(),
  }
  sheets.forEach(({ cells }, index) => storeFormulaText(state, sheetOrder[index], cells))
  try {
    univer.registerPlugin(UniverFormulaEnginePlugin)
    univer.registerPlugin(UniverSheetsPlugin)
    univer.registerPlugin(UniverSheetsFormulaPlugin)
    const runtime = { univer, univerAPI: FUniver.newAPI(univer) }
    // some patches wrap Univer's own classes, which every workbook of a long-lived process shares
    installFormulaResults(runtime, { current: state })
    patches.push(
      installFormulaParser(runtime),
      installFormulaLexerFix(runtime),
      installCriteriaCompareCacheFix(),
      installIfsEmptySetFix(runtime),
      installRateFallback(runtime),
      installDateFunctions(runtime, () => date1904),
      installSheetRangeReferences(runtime),
      // FORMULATEXT reads a kept cell's formula from the file, as the editor's formula index does
      installFormulaExcelFixes(runtime, (sheetId, row, column) =>
        keptFormulas.get(`${sheetId}\u0000${row}\u0000${column}`),
      ),
      installCellFilenameFunction(runtime, () => path),
      installExtraFunctions(runtime, {
        path: () => path,
        pivots: (sheetId) => pivots.get(sheetId) ?? [],
      }),
    )
    const injector = univer.__getInjector()
    const functions = injector.get(IFunctionService)

    // the builtins land in the registry when the engine plugin is ready, which Univer reaches once a
    // unit exists: an empty one stands in while the data is prepared
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
      id: `registry-${run}`,
      name: 'registry',
      sheetOrder,
      styles: {},
      sheets: Object.fromEntries(
        sheets.map(({ name }, index) => [
          sheetOrder[index],
          { id: sheetOrder[index], name, rowCount: 1, columnCount: 1, cellData: {} },
        ]),
      ),
    })
    for (let waited = 0; !functions.hasExecutor('SUM'); waited += 20) {
      if (waited > 5000) throw new Error("Univer's function registry did not fill")
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    const installNames = () => {
      readTables(runtime, state)
      applyDefinedNames(runtime, state.file, state)
    }
    // which formulas are kept depends on the names and the tables
    installNames()

    const cached = new Map()
    const kept = new Set()
    const keptFormulas = new Map()
    const pivots = new Map()
    const sheetData = {}
    sheets.forEach((sheet, index) => {
      const id = sheetOrder[index]
      pivots.set(
        id,
        (sheet.pivots ?? []).flatMap(({ table, cache }) => {
          try {
            return [parsePivotDefinition(table, cache)]
          } catch {
            return []
          }
        }),
      )
      const cellData = {}
      let rows = 1
      let columns = 1
      for (const cell of sheet.cells) {
        rows = Math.max(rows, cell.row + 1)
        columns = Math.max(columns, cell.column + 1)
        const row = (cellData[cell.row] ??= {})
        if (!cell.formula) {
          row[cell.column] = plainCell(cell.value)
          continue
        }
        const cell_ = { formula: cell.formula, arrayRef: cell.arrayRef, value: cell.value }
        cached.set(key(sheet.name, cell.row, cell.column), cell.value)
        if (formulaCellKeepsCache(cell_)) {
          kept.add(key(sheet.name, cell.row, cell.column))
          keptFormulas.set(`${id}\u0000${cell.row}\u0000${cell.column}`, cell.formula)
          row[cell.column] = plainCell(cell.value)
        } else {
          row[cell.column] = cachedFormulaCellData(cell.formula, cell.value)
        }
      }
      sheetData[id] = {
        id,
        name: sheet.name,
        rowCount: Math.max(MINIMUM_SHEET_ROW_COUNT, rows + 1),
        columnCount: Math.max(MINIMUM_SHEET_COLUMN_COUNT, columns + 1),
        cellData,
        // the editor loads a hidden row as hidden; AGGREGATE and SUBTOTAL skip it
        rowData: Object.fromEntries((sheet.hiddenRows ?? []).map((row) => [row, { hd: 1 }])),
      }
    })
    // the parser asks for the names of the open workbook
    injector.get(IUniverInstanceService).disposeUnit(`registry-${run}`)
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
      id: `workbook-${run}`,
      name: 'workbook',
      sheetOrder,
      styles: {},
      sheets: sheetData,
    })
    installNames()
    const commandService = injector.get(ICommandService)
    const finished = waitForCalculation(commandService, timeoutMs)
    await commandService.executeCommand(
      TRIGGER_START,
      { commands: [], forceCalculation: true },
      { onlyLocal: true },
    )
    await finished
    const workbook = injector.get(IUniverInstanceService).getUnit(`workbook-${run}`)
    const results = new Map()
    sheets.forEach((sheet, index) => {
      const worksheet = workbook.getSheetBySheetId(`sheet-${run}-${index}`)
      for (const cell of sheet.cells) {
        if (!cell.formula) continue
        const id = key(sheet.name, cell.row, cell.column)
        if (kept.has(id)) {
          results.set(id, { kind: 'kept' })
          continue
        }
        const raw = resultOf(worksheet.getCellRaw(cell.row, cell.column))
        // an error literal shows the file's value, unless it is plain arithmetic's own #VALUE!
        const expected = cached.get(id)
        const fallsBack =
          raw.isError &&
          hasUsableCachedValue(expected) &&
          expected !== raw.formatted &&
          !(raw.formatted === '#VALUE!' && isPlainArithmeticFormula(cell.formula))
        results.set(id, { kind: fallsBack ? 'fallback' : 'computed', raw })
      }
    })
    const names = new Set()
    for (const sheet of sheets)
      for (const cell of sheet.cells)
        if (cell.formula) for (const name of cell.names ?? []) names.add(name)
    const unsupported = [...names].filter((name) => !functions.hasExecutor(name))
    return { results, unsupported }
  } finally {
    for (const patch of patches) patch?.dispose?.()
    univer.dispose()
  }
}

/**
 * The text the grid shows for a stored value under a number-format `pattern`: Univer's number-format
 * pass, then the editor's fixes. `raw` is a number, text or logical value, or an error literal.
 */
export function editorText(raw, pattern, date1904 = false) {
  if (raw === null || raw === undefined) return ''
  if (typeof raw === 'boolean') return raw ? 'TRUE' : 'FALSE'
  if (typeof raw === 'string') {
    if (ERROR_TYPE_SET.has(raw)) return raw
    if (!pattern || isDefaultFormat(pattern)) return raw
    // a number format reaches text only through its text section (numfmt-fix.ts)
    return fixFormattedValue(pattern, raw, raw) ?? raw
  }
  if (!pattern || isDefaultFormat(pattern)) return formatGeneral(raw, Infinity)
  if (date1904 && isCalendarDatePattern(pattern)) return formatForMeasure(pattern, raw, true)
  const displayed =
    getPatternPreviewIgnoreGeneral(pattern, raw, NUMFMT_LOCALE).result || String(raw)
  return fixFormattedValue(pattern, raw, displayed) ?? displayed
}
