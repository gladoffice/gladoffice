// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import initXlsxWasm, { set_text_format, XlsxEngine } from '@gladoffice/xlsx-wasm/engine'
import { textFunction } from '@gladoffice/sheets-core/display-text'
import { readVisualIds } from '@gladoffice/xlsx-gateway/glad/visual-ids'
import { readChartAxes } from '@gladoffice/sheets-core/chart-axes'
import type { OpenedWorkbook } from './xlsx'
import { MINIMAL_STYLESHEET_XML } from '@gladoffice/xlsx-gateway/gateway/xlsx-default-styles'
import { nameOwnTable, namedFormulas } from '@gladoffice/xlsx-gateway/glad/table-references'
import { lazyEntrySource } from '@gladoffice/xlsx-gateway/glad/basic-workbook'
import { at } from '@gladoffice/platform/zip-names'
import { heldBytes } from '../fs'
import { xlsxWasmPath } from '../resources'
import { CliError, EXIT, type Warning } from '../result'
import { csvToXlsx, sheetNameFromStem } from './csv'
import type { CsvChoice } from '@gladoffice/xlsx-gateway/glad/csv-import'

/**
 * The spreadsheet engine (Calamine reader, IronCalc recalculation) as the
 * browser runs it: packages/xlsx-wasm, loaded in-process. The methods take
 * file paths and answer the engine's JSON protocol.
 */
let ready: Promise<void> | null = null

function loadEngine(): Promise<void> {
  ready ??= (async () => {
    const path = xlsxWasmPath()
    if (!path) {
      throw new CliError(EXIT.conversion, 'the spreadsheet engine (xlsx wasm) was not found', {
        hint: 'install the gladoffice package again; or set GLADOFFICE_XLSX_WASM',
      })
    }
    await initXlsxWasm({ module_or_path: readFileSync(path) })
  })().catch((err) => {
    ready = null
    throw err
  })
  return ready
}

interface CellRange {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}

interface RecalcInput {
  path: string
  edits: readonly { sheet: string; row: number; column: number; input: string }[]
  reads: readonly { sheet: string; range: CellRange }[]
}

/** IronCalc requires the optional stylesheet even for a workbook of plain numbers. */
async function withStyles(engine: XlsxEngine, bytes: Uint8Array): Promise<Uint8Array> {
  const source = await lazyEntrySource(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  )
  if (await source.has('xl/styles.xml')) return bytes
  const styles = { name: 'xl/styles.xml', bytes: new TextEncoder().encode(MINIMAL_STYLESHEET_XML) }
  return engine.save_archive(bytes, { replacements: [], additions: [styles] })
}

/** One engine instance per call; sessions are closed by `stop()`. */
export class XlsxEngineClient {
  private engine: XlsxEngine | null = null
  /** what opening a CSV lost, once for each open */
  readonly warnings: Warning[] = []
  /** recalculation needs an open session; one per file for the client's lifetime */
  /** per session, a visual's id for the engine by the one `open` gave it */
  private readonly mediaIds = new Map<string, Map<string, string>>()
  private readonly recalcSessions = new Map<
    string,
    {
      id: string
      date1904: boolean
      named: RecalcInput['edits']
      expand: ReturnType<typeof namedFormulas>
    }
  >()

  private async instance(): Promise<XlsxEngine> {
    await loadEngine()
    this.engine ??= new XlsxEngine()
    return this.engine
  }

  async open(
    path: string,
    locale = 'en',
    shortDateFormat?: string,
    csv: CsvChoice = {},
    forCalculation = false,
  ): Promise<unknown> {
    const engine = await this.instance()
    let bytes: Uint8Array = heldBytes(path) ?? readFileSync(path)
    let name = basename(path)
    // a CSV or TSV opens as the app opens it: one sheet named after the file, through the
    // same import (Convert's csv → xlsx); a workbook renamed .csv is still read as itself,
    // known by its ZIP local header, not by a text that starts with PK
    const ext = extname(path).toLowerCase()
    if ((ext === '.csv' || ext === '.tsv') && !at(bytes, 0, [0x50, 0x4b, 0x03, 0x04])) {
      const stem = basename(path, extname(path))
      const delimiter = csv.delimiter ?? (ext === '.tsv' ? '\t' : undefined)
      const warn = (warning: Warning) => void this.warnings.push(warning)
      bytes = await csvToXlsx(bytes, sheetNameFromStem(stem), warn, { ...csv, delimiter })
      name = `${stem}.xlsx`
    }
    if (forCalculation) bytes = await withStyles(engine, bytes)
    const wb = engine.open(bytes, name, locale, shortDateFormat) as OpenedWorkbook
    if (wb.visuals) {
      const read = async (paths: string[]) => engine.read_entries(bytes, paths)
      this.mediaIds.set(wb.sessionId, await readVisualIds(wb.visuals, read))
      await readChartAxes(wb.visuals, read)
    }
    return wb
  }

  /**
   * CSV text (UTF-8) as a one-sheet workbook on `skeleton` (the blank package), as Sheets
   * opens a .csv (its delimiter given, or resolved as the text import does); the session is
   * closed again.
   */
  async openCsv(
    csv: Uint8Array,
    skeleton: Uint8Array,
    name: string,
    region?: { marks: string; shortDate: string | undefined },
    delimiter?: string,
  ): Promise<{ bytes: Uint8Array; truncatedRows: number; truncatedColumns: boolean }> {
    const engine = await this.instance()
    const opened = engine.open_csv(
      csv,
      skeleton,
      name,
      'en',
      delimiter,
      region?.shortDate,
      region?.marks,
    ) as {
      metadata: { sessionId: string }
      bytes: Uint8Array
      truncatedRows: number
      truncatedColumns: boolean
    }
    engine.close(opened.metadata.sessionId)
    const { bytes, truncatedRows, truncatedColumns } = opened
    return { bytes, truncatedRows, truncatedColumns }
  }

  async readRange(input: { sessionId: string; sheetId: string; range: CellRange }) {
    const engine = await this.instance()
    return engine.read_range(input.sessionId, input.sheetId, input.range) as unknown
  }

  /** Every formula cell of a sheet, from the worksheet index. */
  async readFormulaCells(input: { sessionId: string; sheetId: string }) {
    const engine = await this.instance()
    return engine.read_formula_cells(input.sessionId, input.sheetId) as unknown
  }

  /** The bytes of a visual or a cell's picture, by the id `open` gave it. */
  async readMedia(input: { sessionId: string; visualId: string }) {
    const engine = await this.instance()
    const id = this.mediaIds.get(input.sessionId)?.get(input.visualId) ?? input.visualId
    return engine.read_media(input.sessionId, id) as { mediaType: string; base64: string }
  }

  async close(sessionId: string): Promise<void> {
    const engine = await this.instance()
    this.mediaIds.delete(sessionId)
    engine.close(sessionId)
  }

  /** Legacy formats (xls, xlsb, ods) → a fresh xlsx with values and formulas, and its sheets. */
  async convertWorkbook(input: {
    path: string
    targetPath: string
  }): Promise<{ sheets: number; bytes: Uint8Array }> {
    const engine = await this.instance()
    const bytes = engine.convert_workbook(readFileSync(input.path))
    const opened = engine.open(bytes, basename(input.targetPath), 'en', undefined) as {
      sessionId: string
      sheets: unknown[]
    }
    engine.close(opened.sessionId)
    return { sheets: opened.sheets.length, bytes }
  }

  /** IronCalc recalculation of the file on disk with `edits` applied; returns the requested cells. */
  async recalcCells(input: RecalcInput): Promise<unknown> {
    const engine = await this.instance()
    let session = this.recalcSessions.get(input.path)
    if (!session) {
      const opened = (await this.open(input.path, 'en', undefined, {}, true)) as OpenedWorkbook
      const named: RecalcInput['edits'][number][] = []
      const expand = namedFormulas(
        opened.sheets.map((s) => s.name),
        opened.definedNames ?? [],
      )
      for (const sheet of opened.sheets) {
        if (!expand && !sheet.tables?.length) continue
        const { cells } = engine.read_formula_cells(opened.sessionId, sheet.id) as {
          cells: { row: number; column: number; formula: string }[]
        }
        for (const cell of cells) {
          const formula = nameOwnTable(cell, sheet.tables ?? []) ?? cell.formula
          const input = expand ? expand(formula, sheet.name) : formula
          if (input && input !== cell.formula)
            named.push({ sheet: sheet.name, row: cell.row, column: cell.column, input })
        }
      }
      session = { id: opened.sessionId, date1904: opened.date1904 === true, named, expand }
      this.recalcSessions.set(input.path, session)
    }
    const { date1904, expand } = session
    const edits = expand
      ? input.edits.map((edit) =>
          edit.input.startsWith('=') ? { ...edit, input: expand(edit.input, edit.sheet) } : edit,
        )
      : input.edits
    // TEXT as the editor computes it (IronCalc's own formatter misses Excel's elapsed time,
    // currency and grouping codes); the engine is shared, so per call, with this file's dates
    set_text_format((value: number | string, code: string) => textFunction(value, code, date1904))
    return engine.recalc_cells(session.id, [...session.named, ...edits], input.reads) as unknown
  }

  stop(): void {
    if (!this.engine) return
    for (const session of this.recalcSessions.values()) {
      try {
        this.engine.close(session.id)
      } catch {}
    }
    this.recalcSessions.clear()
    this.engine.free()
    this.engine = null
  }
}
