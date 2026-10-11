// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import initXlsxWasm, { XlsxEngine } from '../../../xlsx-wasm/generated/gladoffice_xlsx_wasm.js'
import { xlsxWasmPath } from '../resources'
import { CliError, EXIT } from '../result'

/**
 * The spreadsheet engine (Calamine reader, IronCalc recalculation) as the
 * browser runs it: packages/xlsx-wasm, loaded in-process. It replaces the
 * desktop app's native xlsx-sidecar and answers the same JSON protocol, so
 * the methods below keep the sidecar client's path-based shape.
 */
let ready: Promise<void> | null = null

function loadEngine(): Promise<void> {
  ready ??= (async () => {
    const path = xlsxWasmPath()
    if (!path) {
      throw new CliError(EXIT.conversion, 'the spreadsheet engine (xlsx wasm) was not found', {
        hint: 'in a checkout, run `bun run build:wasm`; or set GLADOFFICE_XLSX_WASM',
      })
    }
    await initXlsxWasm({ module_or_path: readFileSync(path) })
  })().catch((err) => {
    ready = null
    throw err
  })
  return ready
}

export interface CellRange {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}

export interface RecalcInput {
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
    return engine.open(readFileSync(path), basename(path), locale, shortDateFormat)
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
      const opened = (await this.open(input.path)) as { sessionId: string }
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
