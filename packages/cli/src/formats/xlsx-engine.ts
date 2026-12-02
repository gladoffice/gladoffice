// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import initXlsxWasm, { XlsxEngine } from '@gladoffice/xlsx-wasm/engine'
import { arrayFormulasAsValues } from '@gladoffice/sheets-core/array-formulas'
import { resolveRelTarget } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import {
  parseRelationships,
  parseSheetElements,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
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

/** The engine's limit for one part read whole (browser.rs MAX_ENTRY_BYTES). */
const MAX_PART_BYTES = 64 * 1024 * 1024

/**
 * The worksheet parts the array-formula rewrite reads: a part too large to read whole is
 * left as it is (the engine then opens it as usual, or refuses it as it would anyway).
 */
export function rewritableWorksheets(
  manifest: readonly { name: string; uncompressedSize: number }[],
): string[] {
  return manifest
    .filter(
      (e) => /^xl\/worksheets\/[^/]+\.xml$/.test(e.name) && e.uncompressedSize <= MAX_PART_BYTES,
    )
    .map((e) => e.name)
}

/** One engine instance per call; sessions are closed by `stop()`. */
export class XlsxEngineClient {
  private engine: XlsxEngine | null = null
  /** recalculation needs an open session; one per file for the client's lifetime */
  private readonly recalcSessions = new Map<string, string>()
  private readonly arrayCells = new Map<string, Map<string, string[]>>()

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
   * is not read with implicit intersection and its dependents get Excel's results; one
   * without a stored value becomes #NAME?, so its dependents are left to Excel too. The
   * cells rewritten are kept, by sheet name, in `arrayCells` for the caller.
   */
  private arrayFormulasAsValues(
    engine: XlsxEngine,
    bytes: Uint8Array,
    arrayCells: Map<string, string[]>,
  ): Uint8Array {
    const worksheets = rewritableWorksheets(
      engine.archive_manifest(bytes) as { name: string; uncompressedSize: number }[],
    )
    if (worksheets.length === 0) return bytes
    const text = (name: string) =>
      new TextDecoder().decode((engine.read_entries(bytes, [name]) as EntryBytes[])[0]!.bytes)
    // part → sheet name, read only once a part holds an array formula
    let sheetOf: Map<string, string> | undefined
    const sheetNameOf = (part: string) => {
      if (!sheetOf) {
        const rels = parseRelationships(text('xl/_rels/workbook.xml.rels'))
        sheetOf = new Map(
          parseSheetElements(text('xl/workbook.xml')).flatMap((sheet) => {
            const rel = rels.find((r) => r.id === sheet.relationshipId)
            return rel ? [[resolveRelTarget('xl/workbook.xml', rel.target), sheet.name]] : []
          }),
        )
      }
      return sheetOf.get(part)
    }
    const replacements = []
    // one part at a time: the engine reads at most 256 MiB of parts per call
    for (const name of worksheets) {
      const xml = text(name)
      const found: string[] = []
      const rewritten = arrayFormulasAsValues(xml, found)
      if (rewritten === xml) continue
      replacements.push({ name, bytes: new TextEncoder().encode(rewritten) })
      const sheet = sheetNameOf(name)
      if (sheet) arrayCells.set(sheet, found)
    }
    return replacements.length ? engine.save_archive(bytes, { replacements }) : bytes
  }

  /** The array and data-table formula cells (`A1`) the recalculation of `path` read as values, by sheet. */
  arrayFormulaCells(path: string): ReadonlyMap<string, readonly string[]> {
    return this.arrayCells.get(path) ?? new Map()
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
      const arrayCells = new Map<string, string[]>()
      this.arrayCells.set(input.path, arrayCells)
      const opened = engine.open(
        this.arrayFormulasAsValues(engine, bytes, arrayCells),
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
    this.arrayCells.clear()
    this.engine.free()
    this.engine = null
  }
}
