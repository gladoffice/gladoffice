// SPDX-License-Identifier: Apache-2.0
import { readFile, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { planCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import {
  assertManifestPreserved,
  type ArchiveEntry,
  type StreamingSaveRequest,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-package-io'
import initXlsxWasm, { XlsxEngine } from '@gladoffice/xlsx-wasm/engine'
import { applyBrowserPlan, browserEntrySource } from '../src/web/archive-source'

let ready: Promise<unknown> | undefined

/** The spreadsheet engine the browser runs (packages/xlsx-wasm), loaded in
 * process. Run `bun run build:wasm` first; the generated module is not tracked.
 * The path is joined, not a `new URL(…, import.meta.url)`, which jsdom tests turn
 * into an asset URL. */
export async function loadXlsxEngine(): Promise<XlsxEngine> {
  ready ??= initXlsxWasm({
    module_or_path: readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm',
      ),
    ),
  })
  await ready
  return new XlsxEngine()
}

interface CellRange {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}

/** Path-based test client over one in-process engine instance. */
export class XlsxTestEngine {
  private engine: XlsxEngine | undefined
  private readonly recalcSessions = new Map<string, string>()

  private async instance(): Promise<XlsxEngine> {
    this.engine ??= await loadXlsxEngine()
    return this.engine
  }

  async open(path: string, locale = 'zh', shortDateFormat?: string): Promise<unknown> {
    const engine = await this.instance()
    return engine.open(await readFile(path), basename(path), locale, shortDateFormat)
  }

  async readRange(input: { sessionId: string; sheetId: string; range: CellRange }) {
    const engine = await this.instance()
    return engine.read_range(input.sessionId, input.sheetId, input.range) as unknown
  }

  async readMedia(input: { sessionId: string; visualId: string }) {
    const engine = await this.instance()
    return engine.read_media(input.sessionId, input.visualId) as unknown
  }

  async close(sessionId: string): Promise<void> {
    const engine = await this.instance()
    engine.close(sessionId)
  }

  /** Recalculates the workbook at `path` with the complete pending edit set. */
  async recalcCells(input: {
    path: string
    edits: readonly { sheet: string; row: number; column: number; input: string }[]
    reads: readonly { sheet: string; range: CellRange }[]
  }): Promise<unknown> {
    const engine = await this.instance()
    let sessionId = this.recalcSessions.get(input.path)
    if (!sessionId) {
      sessionId = ((await this.open(input.path, 'en')) as { sessionId: string }).sessionId
      this.recalcSessions.set(input.path, sessionId)
    }
    return engine.recalc_cells(sessionId, input.edits, input.reads) as unknown
  }

  /** The archive operations the browser save path uses, over this engine. */
  async archive() {
    const engine = await this.instance()
    return {
      archiveManifest: async (bytes: Uint8Array) =>
        engine.archive_manifest(bytes) as ArchiveEntry[],
      readSheetRows: async (bytes: Uint8Array, name: string, rows: readonly number[]) =>
        engine.read_sheet_rows(bytes, name, rows) as import('@gladoffice/xlsx-wasm').SheetRows,
      readEntries: async (bytes: Uint8Array, names: readonly string[]) =>
        engine.read_entries(bytes, names) as { name: string; bytes: Uint8Array }[],
      scanEntries: async (bytes: Uint8Array, names: readonly string[], needle: string) =>
        engine.scan_entries(bytes, names, needle) as string[],
      arrayRanges: async (bytes: Uint8Array, name: string) =>
        engine.array_ranges(bytes, name) as string[],
      saveArchive: async (
        bytes: Uint8Array,
        changes: Parameters<XlsxEngine['save_archive']>[1],
      ): Promise<Uint8Array> => engine.save_archive(bytes, changes),
    }
  }

  /** Plans `request` against `sourcePath` and writes the result to `targetPath`
   * through the browser save path; untouched entries must survive unchanged. */
  async save(
    request: Omit<StreamingSaveRequest, 'client'> & { sourcePath: string; targetPath: string },
  ) {
    const archive = await this.archive()
    const bytes = new Uint8Array(await readFile(request.sourcePath))
    const plan = await planCellEditsToXlsx(
      await browserEntrySource(archive, bytes),
      request.edits,
      request.structuralOps ?? [],
      request.chartEdits ?? [],
      request.sheetPlan,
      request.filterStates ?? [],
      request.hyperlinkEdits ?? [],
      request.cfStates ?? [],
      request.dvStates ?? [],
      request.sheetProtections ?? [],
      request.definedNamesState ?? null,
      request.visualAdditions ?? [],
      request.pageSetupStates ?? [],
      request.noteStates ?? [],
      request.tableAdditions ?? [],
      request.pivotAdditions ?? [],
      request.pivotCacheRefreshPaths ?? [],
      request.pivotRefreshUpdates ?? [],
      request.visualEdits ?? [],
      request.sparklineAdditions ?? [],
      request.formulaValues ?? [],
      request.themeState ?? null,
      request.workbookProtectionState ?? null,
      request.protectedRangeStates ?? [],
      request.bulkConstantFills ?? [],
    )
    const saved = await applyBrowserPlan(archive, bytes, plan)
    assertManifestPreserved(
      plan,
      await archive.archiveManifest(bytes),
      await archive.archiveManifest(saved),
    )
    await writeFile(request.targetPath, saved)
    return {
      touchedEntries: plan.touchedEntries,
      removedEntries: plan.removedEntries,
      addedEntries: plan.addedEntries,
    }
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
    this.engine = undefined
  }
}
