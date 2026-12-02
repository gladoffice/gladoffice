// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import initXlsxWasm, { XlsxEngine } from '@gladoffice/xlsx-wasm/engine'
import { arrayFormulasAsValues } from '@gladoffice/sheets-core/array-formulas'
import { xlsxWasmPath } from '../resources'
import { CliError, EXIT } from '../result'
import { csvToXlsx, sheetNameFromStem } from './csv'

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

interface EntryBytes {
  name: string
  bytes: Uint8Array
}

interface RecalcInput {
  path: string
  edits: readonly { sheet: string; row: number; column: number; input: string }[]
  reads: readonly { sheet: string; range: CellRange }[]
}

/** One engine instance per call; sessions are closed by `stop()`. */
export class XlsxEngineClient {
  private engine: XlsxEngine | null = null
  /** recalculation needs an open session; one per file for the client's lifetime */
  private readonly recalcSessions = new Map<string, string>()

  private async instance(): Promise<XlsxEngine> {
    await loadEngine()
    this.engine ??= new XlsxEngine()
    return this.engine
  }

  async open(path: string, locale = 'en', shortDateFormat?: string): Promise<unknown> {
    const engine = await this.instance()
    const { bytes, name } = await this.workbookBytes(path)
    return engine.open(bytes, name, locale, shortDateFormat)
  }

  private async workbookBytes(path: string): Promise<{ bytes: Uint8Array; name: string }> {
    let bytes: Uint8Array = readFileSync(path)
    let name = basename(path)
    // a CSV or TSV opens as the app opens it: one sheet named after the file, through the
    // same import (Convert's csv → xlsx); a workbook renamed .csv is still read as itself
    const ext = extname(path).toLowerCase()
    if ((ext === '.csv' || ext === '.tsv') && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      const stem = basename(path, extname(path))
      // a sheet read has no warning channel here; convert and create warn `csv_truncated`
      bytes = await csvToXlsx(bytes, sheetNameFromStem(stem), () => {})
      name = `${stem}.xlsx`
    }
    return { bytes, name }
  }

  /**
   * The bytes IronCalc recalculates: an array or data-table formula cell becomes its stored
   * value, as the app's save does (apps/sheets formula-cache.ts), so a dynamic-array formula
   * is not read with implicit intersection and its dependents get Excel's results.
   */
  private arrayFormulasAsValues(engine: XlsxEngine, bytes: Uint8Array): Uint8Array {
    const worksheets = (engine.archive_manifest(bytes) as { name: string }[])
      .map((entry) => entry.name)
      .filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name))
    if (worksheets.length === 0) return bytes
    const replacements = []
    for (const entry of engine.read_entries(bytes, worksheets) as EntryBytes[]) {
      const xml = new TextDecoder().decode(entry.bytes)
      const rewritten = arrayFormulasAsValues(xml)
      if (rewritten !== xml)
        replacements.push({ name: entry.name, bytes: new TextEncoder().encode(rewritten) })
    }
    return replacements.length ? engine.save_archive(bytes, { replacements }) : bytes
  }

  /**
   * CSV text (UTF-8) as a one-sheet workbook on `skeleton` (the blank package), as Sheets
   * opens a .csv (its delimiter resolved as the text import does); the session is closed again.
   */
  async openCsv(
    csv: Uint8Array,
    skeleton: Uint8Array,
    name: string,
  ): Promise<{ bytes: Uint8Array; truncatedRows: number; truncatedColumns: boolean }> {
    const engine = await this.instance()
    const opened = engine.open_csv(csv, skeleton, name, 'en', undefined, undefined) as {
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

  async close(sessionId: string): Promise<void> {
    const engine = await this.instance()
    engine.close(sessionId)
  }

  /** Legacy formats (xls, xlsb, ods) → a fresh xlsx with values and formulas. */
  async convertWorkbook(input: { path: string; targetPath: string }): Promise<{ sheets: number }> {
    const engine = await this.instance()
    const bytes = engine.convert_workbook(readFileSync(input.path))
    writeFileSync(input.targetPath, bytes)
    const opened = engine.open(bytes, basename(input.targetPath), 'en', undefined) as {
      sessionId: string
      sheets: unknown[]
    }
    engine.close(opened.sessionId)
    return { sheets: opened.sheets.length }
  }

  /** IronCalc recalculation of the file on disk with `edits` applied; returns the requested cells. */
  async recalcCells(input: RecalcInput): Promise<unknown> {
    const engine = await this.instance()
    let sessionId = this.recalcSessions.get(input.path)
    if (!sessionId) {
      const { bytes, name } = await this.workbookBytes(input.path)
      const opened = engine.open(
        this.arrayFormulasAsValues(engine, bytes),
        name,
        'en',
        undefined,
      ) as { sessionId: string }
      sessionId = opened.sessionId
      this.recalcSessions.set(input.path, sessionId)
    }
    return engine.recalc_cells(sessionId, input.edits, input.reads) as unknown
  }

  stop(): void {
    if (!this.engine) return
    for (const sessionId of this.recalcSessions.values()) {
      try {
        this.engine.close(sessionId)
      } catch {}
    }
    this.recalcSessions.clear()
    this.engine.free()
    this.engine = null
  }
}
