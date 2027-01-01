// SPDX-License-Identifier: Apache-2.0
/**
 * The engine side of the Sheets fidelity harness (tools/sheets-fidelity/README.md), a child
 * process of run.mjs, so that a WebAssembly trap or a runaway recalculation costs one file and a
 * kill by pid ends it. `--serve` keeps it alive for many workbooks (loading the editor's 19 MB
 * bundle costs more than most workbooks), one job at a time over the IPC channel; run.mjs
 * replaces it after a timeout, a crash or a number of jobs. Without it, one workbook:
 *
 *   node tools/sheets-fidelity/engine.mjs <file.xlsx> <out dir> '<options json>'
 *
 * It opens the workbook as the CLI and the editor do (`@gladoffice/xlsx-wasm/engine`: the
 * Calamine reader and the IronCalc recalculation), then writes, in stages so that a crash
 * keeps what came before:
 *
 *   engine.json  load (time, sheets), formulas (every formula cell recomputed by IronCalc and
 *                compared with Excel's cached value; per function and per kind), errors
 *   grid.json    the text the grid shows for every value cell (sheets-core's `displayText`,
 *                the call the CLI's CSV export makes), for run.mjs to set against LibreOffice's
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import init, { set_text_format, XlsxEngine } from '@gladoffice/xlsx-wasm/engine'
import './ts-resolve.mjs'
import { compareFormula, functionsOf, summarizeFormulas } from './score.mjs'
import { buildEditorBundle } from './univer.mjs'

const { displayText, textFunction } = await import('@gladoffice/sheets-core/display-text')

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SERVE = process.argv[2] === '--serve'
const DEFAULTS = {
  engine: 'univer',
  univerTimeoutMs: 45_000,
  maxRows: 20_000,
  maxFormulas: 300_000,
  tolerance: 1e-9,
}
// the job in hand: set by `startJob` before the stages run
let file
let outDir
let options

/** The engine's own limits: cells a `read_range` and a `recalc_cells` may answer in one call. */
const READ_CELLS = 50_000
const RECALC_CELLS = 20_000
const MAX_COLUMNS = 2_000
const INDEX_DEADLINE_MS = 120_000

let result
let grid
const flush = () => writeFileSync(join(outDir, 'engine.json'), JSON.stringify(result))
const flushGrid = () => writeFileSync(join(outDir, 'grid.json'), JSON.stringify(grid))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const lap = (name, since) => (result.ms[name] = Date.now() - since)
const fail = (stage, error) => {
  result.errors.push({
    stage,
    message: String(error?.message ?? error)
      .split('\n')[0]
      .slice(0, 300),
  })
  flush()
}

/** Calls `read` until the engine's background index has what `done` wants. */
async function indexed(read, done, what) {
  const deadline = Date.now() + INDEX_DEADLINE_MS
  for (;;) {
    const r = read()
    if (done(r)) return r
    if (Date.now() > deadline) throw new Error(`${what}: the workbook did not finish indexing`)
    await sleep(100)
  }
}

const wasm =
  process.env.GLADOFFICE_XLSX_WASM ||
  join(ROOT, 'packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm')
await init({ module_or_path: readFileSync(wasm) })
const engine = new XlsxEngine()

/** The functions of `names` the engine lacks: it answers `#NAME?` where a known one answers anything else. */
async function unsupportedAmong(names) {
  if (!names.length) return new Set()
  const blank = engine.open(
    readFileSync(join(ROOT, 'fixtures/blank/blank.xlsx')),
    'blank.xlsx',
    'en',
    undefined,
  )
  try {
    const sheet = blank.sheets[0].name
    const ask = (batch) => {
      const edits = batch.map((name, row) => ({ sheet, row, column: 0, input: `=${name}()` }))
      const reads = [
        { sheet, range: { startRow: 0, endRow: batch.length - 1, startColumn: 0, endColumn: 0 } },
      ]
      return engine
        .recalc_cells(blank.sessionId, edits, reads)
        .cells.filter((c) => c.formatted === '#NAME?')
        .map((c) => batch[c.row])
    }
    try {
      return new Set(ask(names))
    } catch {
      // a name the engine refuses to take as input spoils the batch: ask one by one, a refusal meaning it lacks the function
      return new Set(
        names.filter((name) => {
          try {
            return ask([name]).length > 0
          } catch {
            return true
          }
        }),
      )
    }
  } finally {
    engine.close(blank.sessionId)
  }
}

/** The place of a number-format code in a sheet's table of codes, which it joins when new. */
function formatIndex(entry, code) {
  const wanted = code || 'General'
  const at = entry.formats.indexOf(wanted)
  return at >= 0 ? at : entry.formats.push(wanted) - 1
}

/** Consecutive cells of a row as one range, so a sparse formula list reads without a dense box. */
function runsOf(cells) {
  const runs = []
  for (const cell of cells) {
    const last = runs.at(-1)
    if (last && last.row === cell.row && last.end + 1 === cell.column) last.end = cell.column
    else runs.push({ row: cell.row, start: cell.column, end: cell.column })
  }
  return runs
}

/** The editor's engine, loaded from its bundle (built beside the output when the run did not give one). */
async function loadEditor() {
  const bundle = options.bundle ?? join(outDir, 'univer-editor.mjs')
  if (!existsSync(bundle)) await buildEditorBundle(bundle)
  return import(pathToFileURL(bundle).href)
}

/**
 * `--engine univer`: the formulas as the editor shows them. A workbook of up to FORMULA_MODE_MAX_CELLS
 * cells is recalculated by Univer in one forced pass, as the editor does once it has loaded; a larger one
 * shows the file's cached values, so its formulas are not compared. The grid's text is the editor's
 * (`editorText`) of what the editor shows.
 */
/** The XML of each PivotTable part of a sheet and of its cache, for GETPIVOTDATA. */
function pivotParts(bytes, sheet) {
  const pivots = (sheet.pivotTables ?? []).filter((pivot) => pivot.cachePath)
  if (!pivots.length) return []
  try {
    const names = pivots.flatMap((pivot) => [pivot.path, pivot.cachePath])
    const text = new Map(
      engine
        .read_entries(bytes, names)
        .map((entry) => [entry.name, Buffer.from(entry.bytes).toString('utf8')]),
    )
    return pivots.map((pivot) => ({
      table: text.get(pivot.path),
      cache: text.get(pivot.cachePath),
    }))
  } catch {
    return []
  }
}

async function editorStage({ editor, book, bytes, sheets, date1904, formulaCells, models }) {
  const key = (sheet, row, column) => `${sheet}\u0000${row}\u0000${column}`
  const capped = formulaCells.length > options.maxFormulas
  const toCompare = capped ? formulaCells.slice(0, options.maxFormulas) : formulaCells
  result.formulas = {
    engine: 'univer',
    total: formulaCells.length,
    ...(capped ? { capped: options.maxFormulas } : {}),
  }
  const calculate = result.load.cells <= editor.FORMULA_MODE_MAX_CELLS && toCompare.length > 0
  result.formulas.mode = calculate ? 'recalculated' : toCompare.length ? 'cached' : 'none'
  const answers = new Map()
  let unsupported = []
  let t = Date.now()
  if (calculate) {
    try {
      const names = new Map(
        toCompare.map((c) => [key(c.sheet, c.row, c.column), functionsOf(c.formula)]),
      )
      const input = sheets.map((sheet, index) => {
        const entry = grid.sheets[index]
        return {
          name: sheet.name,
          hiddenRows: entry.hiddenRows ?? [],
          tables: sheet.tables ?? [],
          pivots: pivotParts(bytes, sheet),
          cells: models.get(entry).map((cell) => ({
            ...cell,
            names: cell.formula ? names.get(key(sheet.name, cell.row, cell.column)) : undefined,
          })),
        }
      })
      const calculated = await editor.recalculate({
        sheets: input,
        definedNames: book.definedNames ?? [],
        date1904,
        path: file,
        timeoutMs: options.univerTimeoutMs,
      })
      for (const [id, answer] of calculated.results) answers.set(id, answer)
      unsupported = calculated.unsupported
    } catch (error) {
      fail('recalc', error)
      result.formulas.mode = 'failed'
    }
  }
  lap('recalc', t)
  flush()

  t = Date.now()
  try {
    const shown = new Map()
    let skip = null
    if (result.formulas.mode === 'recalculated') {
      const compared = toCompare.map((cell) => {
        const id = key(cell.sheet, cell.row, cell.column)
        const answer = answers.get(id)
        if (!answer) return { ...cell, kind: 'not-returned' }
        // the editor shows the file's value for a formula it keeps and for an error it falls back from
        if (answer.kind === 'kept') {
          shown.set(id, cell.expected)
          return { ...cell, kind: 'kept', ours: cell.expected }
        }
        if (answer.kind === 'fallback') {
          shown.set(id, cell.expected)
          return { ...cell, kind: 'fallback', ours: answer.raw.formatted }
        }
        const raw = answer.raw
        shown.set(id, raw.isError ? raw.formatted : (raw.boolean ?? raw.number ?? raw.formatted))
        return {
          ...cell,
          kind: compareFormula(cell.expected, raw, options.tolerance).kind,
          ours: raw.formatted,
        }
      })
      const { summary, derived } = summarizeFormulas(compared, new Set(unsupported))
      Object.assign(result.formulas, summary)
      // volatile cells and what inherits their wrong values: LibreOffice recalculates them too
      skip = new Set(derived.map((c) => key(c.sheet, c.row, c.column)))
    }
    // the grid's text: the editor's, of the value the editor shows
    for (const [index, sheet] of sheets.entries()) {
      const entry = grid.sheets[index]
      for (const cell of models.get(entry)) {
        const id = key(sheet.name, cell.row, cell.column)
        let value = cell.value
        let origin = 0
        if (cell.formula && shown.has(id)) value = shown.get(id)
        if (cell.formula && (cell.value === null || cell.value === undefined) && shown.has(id))
          origin = 1
        if (value === null || value === undefined || (value === '' && origin === 1)) continue
        if (skip?.has(id)) origin = 2
        entry.cells.push([
          cell.row,
          cell.column,
          editor.editorText(value, cell.code, date1904),
          formatIndex(entry, cell.code),
          typeof value === 'string' ? null : typeof value === 'boolean' ? null : value,
          origin,
        ])
      }
    }
  } catch (error) {
    fail('compare', error)
  }
  lap('compare', t)
}

/** closes the open workbook's session once the job is done; a long-lived process keeps none */
let closeSession = () => {}

async function main() {
  closeSession = () => {}
  try {
    await stages()
  } finally {
    try {
      closeSession()
    } catch {
      // the session may be gone with a trap
    }
  }
}

async function stages() {
  const bytes = readFileSync(file)
  let t = Date.now()
  let book
  try {
    book = engine.open(bytes, basename(file), 'en', undefined)
  } catch (error) {
    result.load = { ok: false, ms: Date.now() - t }
    fail('open', error)
    return
  }
  const sheets = book.sheets.filter((s) => !s.chartSheet)
  const date1904 = book.date1904 === true
  closeSession = () => engine.close(book.sessionId)
  result.load = {
    ok: true,
    ms: Date.now() - t,
    sheets: book.sheets.length,
    chartSheets: book.sheets.length - sheets.length,
    hiddenSheets: book.sheets.filter((s) => s.hidden).length,
    cells: sheets.reduce((n, s) => n + s.rowCount * s.columnCount, 0),
    date1904,
  }
  flush()

  // the editor's engine, loaded from its bundle: it decides how much of the workbook is read
  t = Date.now()
  const editor = options.engine === 'univer' ? await loadEditor() : null
  lap('editor-load', t)
  const wholeBook = editor !== null && result.load.cells <= editor.FORMULA_MODE_MAX_CELLS

  // values: every cell the grid would show, and the formula cells (cached value, formula)
  t = Date.now()
  const formulaCells = []
  const pending = []
  /** with the editor's engine, the cells as read: their text waits for the formulas' values */
  const models = new Map()
  try {
    for (const sheet of sheets) {
      const entry = {
        name: sheet.name,
        hidden: sheet.hidden === true,
        formats: [],
        cells: [],
        rows: sheet.rowCount,
        columns: sheet.columnCount,
      }
      grid.sheets.push(entry)
      models.set(entry, [])
      const listed = await indexed(
        () => engine.read_formula_cells(book.sessionId, sheet.id),
        (r) => r.indexingComplete,
        sheet.name,
      )
      if (listed.truncated) result.load.formulaListTruncated = true
      for (const cell of listed.cells)
        if (cell.formula)
          formulaCells.push({
            sheet: sheet.name,
            row: cell.row,
            column: cell.column,
            formula: cell.formula,
            expected: cell.value,
          })
      const columnStyles = new Map()
      for (const span of sheet.columnWidths ?? [])
        if (span.styleIndex !== undefined)
          for (let c = span.startColumn; c <= span.endColumn && c < sheet.columnCount; c++)
            columnStyles.set(c, span.styleIndex)
      // the editor recalculates a small workbook whole: its formulas need every cell they name
      const rows = wholeBook ? sheet.rowCount : Math.min(sheet.rowCount, options.maxRows)
      const columns = wholeBook ? sheet.columnCount : Math.min(sheet.columnCount, MAX_COLUMNS)
      if (rows < sheet.rowCount) entry.truncatedRows = sheet.rowCount - rows
      const height = Math.max(1, Math.floor(READ_CELLS / Math.max(1, columns)))
      for (let startRow = 0; startRow < rows && columns > 0; startRow += height) {
        const range = {
          startRow,
          endRow: Math.min(rows, startRow + height) - 1,
          startColumn: 0,
          endColumn: columns - 1,
        }
        const read = await indexed(
          () => engine.read_range(book.sessionId, sheet.id, range),
          (r) =>
            r.indexingComplete ||
            r.indexedThroughRow === undefined ||
            (r.indexedThroughRow !== null && r.indexedThroughRow >= range.endRow),
          sheet.name,
        )
        const rowStyles = new Map((read.rows ?? []).map((row) => [row.row, row.styleIndex]))
        // AGGREGATE and SUBTOTAL skip hidden rows
        for (const row of read.rows ?? []) if (row.hidden) (entry.hiddenRows ??= []).push(row.row)
        for (const cell of read.cells) {
          const style = cell.styleIndex ?? rowStyles.get(cell.row) ?? columnStyles.get(cell.column)
          const code = style === undefined ? undefined : book.styles?.[style]?.numberFormat
          if (options.engine === 'univer') {
            models.get(entry).push({
              row: cell.row,
              column: cell.column,
              value: cell.value ?? null,
              code,
              formula: cell.formula,
              arrayRef: cell.arrayRef,
            })
            continue
          }
          if (cell.value === undefined || cell.value === null) {
            if (cell.formula) pending.push({ entry, row: cell.row, column: cell.column, code })
            continue
          }
          const raw = typeof cell.value === 'string' ? null : cell.value
          entry.cells.push([
            cell.row,
            cell.column,
            displayText(cell.value, code, date1904),
            formatIndex(entry, code),
            raw,
            0,
          ])
        }
      }
    }
  } catch (error) {
    fail('read', error)
  }
  lap('read', t)
  flushGrid()

  if (options.engine === 'univer') {
    await editorStage({ editor, book, bytes, sheets, date1904, formulaCells, models })
    flush()
    flushGrid()
    return
  }

  // formulas: recomputed by IronCalc over the whole workbook, one request per 20,000 cells
  t = Date.now()
  const capped = formulaCells.length > options.maxFormulas
  const toCompare = capped ? formulaCells.slice(0, options.maxFormulas) : formulaCells
  result.formulas = {
    engine: 'ironcalc',
    total: formulaCells.length,
    ...(capped ? { capped: options.maxFormulas } : {}),
  }
  const answers = new Map()
  const key = (sheet, row, column) => `${sheet}\u0000${row}\u0000${column}`
  // as the CLI does (packages/cli/src/formats/xlsx-engine.ts)
  set_text_format((value, code) => textFunction(value, code, date1904))
  let recalcFailed = false
  if (toCompare.length) {
    try {
      const bySheet = new Map()
      for (const cell of toCompare) {
        if (!bySheet.has(cell.sheet)) bySheet.set(cell.sheet, [])
        bySheet.get(cell.sheet).push(cell)
      }
      let reads = []
      let count = 0
      const send = () => {
        if (!reads.length) return
        for (const c of engine.recalc_cells(book.sessionId, [], reads).cells)
          answers.set(key(c.sheet, c.row, c.column), c)
        reads = []
        count = 0
      }
      for (const [sheet, cells] of bySheet) {
        cells.sort((a, b) => a.row - b.row || a.column - b.column)
        for (const run of runsOf(cells)) {
          const length = run.end - run.start + 1
          if (count + length > RECALC_CELLS) send()
          for (let c = run.start; c <= run.end; c += RECALC_CELLS) {
            const end = Math.min(run.end, c + RECALC_CELLS - 1)
            reads.push({
              sheet,
              range: { startRow: run.row, endRow: run.row, startColumn: c, endColumn: end },
            })
            count += end - c + 1
          }
        }
      }
      send()
    } catch (error) {
      recalcFailed = true
      fail('recalc', error)
    }
  }
  lap('recalc', t)
  flush()

  if (!recalcFailed) {
    t = Date.now()
    try {
      const names = [...new Set(toCompare.flatMap((c) => functionsOf(c.formula)))]
      const unsupported = await unsupportedAmong(names)
      const compared = toCompare.map((cell) => {
        const ours = answers.get(key(cell.sheet, cell.row, cell.column))
        return {
          ...cell,
          ours: ours?.formatted,
          kind: compareFormula(cell.expected, ours, options.tolerance).kind,
        }
      })
      const { summary, derived } = summarizeFormulas(compared, unsupported)
      Object.assign(result.formulas, summary)
      // volatile cells and what inherits their wrong values: LibreOffice recalculates them too, so their text is not compared
      const skip = new Set(derived.map((c) => key(c.sheet, c.row, c.column)))
      for (const entry of grid.sheets)
        for (const cell of entry.cells) if (skip.has(key(entry.name, cell[0], cell[1]))) cell[5] = 2
      for (const pend of pending) {
        const ours = answers.get(key(pend.entry.name, pend.row, pend.column))
        if (ours && ours.formatted !== '')
          pend.entry.cells.push([
            pend.row,
            pend.column,
            ours.formatted,
            formatIndex(pend.entry, pend.code),
            ours.number ?? null,
            1,
          ])
      }
    } catch (error) {
      fail('compare', error)
    }
    lap('compare', t)
  }
  flush()
  flushGrid()
}

function startJob(job) {
  file = job.file
  outDir = job.outDir
  options = { ...DEFAULTS, ...JSON.parse(job.options ?? '{}') }
  result = { load: null, formulas: null, errors: [], ms: {} }
  grid = { sheets: [] }
  mkdirSync(outDir, { recursive: true })
}

/** One workbook: the stages of `main`, a crash kept as an error, the output files written. */
async function runJob(job) {
  startJob(job)
  const started = Date.now()
  try {
    await main()
  } catch (error) {
    fail('engine', error)
  } finally {
    result.ms.total = Date.now() - started
    flush()
  }
}

if (SERVE) {
  process.on('message', async (job) => {
    await runJob(job)
    process.send({ id: job.id, rss: process.memoryUsage().rss })
  })
  process.send({ ready: true })
} else {
  const [workbook, out, optionsJson = '{}'] = process.argv.slice(2)
  await runJob({ file: workbook, outDir: out, options: optionsJson })
  try {
    engine.free()
  } catch {
    // the module may be gone after a trap
  }
}
