// SPDX-License-Identifier: Apache-2.0
// What Sheets runs in its engine worker next to the engine (docs/spec/editors/spreadsheet.md,
// Off the page): a CSV's decode and open, a workbook's hash, the save plan and the Office
// compatibility repair. Nothing here touches the DOM; the heavy modules load on first use,
// so the worker's first open loads only the engine.
import type { EngineTaskContext } from '@gladoffice/xlsx-wasm'
import type { ArchiveEntry, BytesEntry, CsvOpenResult, SheetRows } from '@gladoffice/xlsx-wasm'
import type { WorkbookSaveRequest } from '../shared/desktop-api'
import { zipNames } from '@gladoffice/platform/magic'
import { contentDigest } from '@gladoffice/platform/content-digest'

/** How a text file opens: its kind, its sheet's name and the UI language's legacy charset. */
export interface TextOpenOptions {
  kind: 'csv' | 'tsv' | 'json'
  name: string
  sheet: string
  /** the legacy charset that breaks ties (the UI language's) */
  charset?: string | undefined
}
/** A text file opened as a workbook: the engine's result and the package's SHA-256. */
export type TextOpened<T = unknown> = CsvOpenResult<T> & { sha256: string }

/** The archive commands over the engine in this worker: no copy crosses a thread. */
function archiveClient(context: EngineTaskContext) {
  return {
    archiveManifest: async (bytes: Uint8Array) =>
      context.call<ArchiveEntry[]>('archiveManifest', bytes),
    readEntries: async (bytes: Uint8Array, names: readonly string[]) =>
      context.call<BytesEntry[]>('readEntries', bytes, names),
    readSheetRows: async (bytes: Uint8Array, name: string, rows: readonly number[]) =>
      context.call<SheetRows>('readSheetRows', bytes, name, rows),
    scanEntries: async (bytes: Uint8Array, names: readonly string[], needle: string) =>
      context.call<string[]>('scanEntries', bytes, names, needle),
    saveArchive: async (bytes: Uint8Array, changes: unknown) =>
      context.call<Uint8Array>('saveArchive', bytes, changes),
  }
}

export const sheetsTasks = {
  open(context: EngineTaskContext, bytes: Uint8Array, ...options: string[]) {
    // The reader tolerates case drift, but both the save planner and Office repair
    // require these names. Catch it before the user makes an edit.
    for (const name of zipNames(bytes)) {
      const path = name.replaceAll('\\', '/').replace(/^\/+/, '')
      if (
        /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels)$/i.test(path) &&
        path !== path.toLowerCase()
      ) {
        throw new Error(
          `The workbook part ${name} has unsupported letter case. Save a new XLSX copy in Excel or LibreOffice and open it here.`,
        )
      }
    }
    return context.call('open', bytes, ...options)
  },
  /**
   * A CSV, TSV or JSON file from its raw bytes: decoded (the charset rules of the text
   * import), a JSON list turned into its CSV, encoded as UTF-8 and opened on the blank
   * package. Null when the JSON is not a table.
   */
  async openText(
    context: EngineTaskContext,
    raw: Uint8Array,
    options: TextOpenOptions,
  ): Promise<TextOpened | null> {
    const { blankXlsxBuffer, decodeCsvBuffer } =
      await import('@gladoffice/xlsx-gateway/gateway/csv-import')
    let text: string | null = decodeCsvBuffer(raw, options.charset)
    if (options.kind === 'json') text = (await import('../shared/json-table')).jsonTableCsv(text)
    if (text === null) return null
    const opened = context.call<CsvOpenResult>(
      'openCsv',
      new TextEncoder().encode(text),
      new Uint8Array(await blankXlsxBuffer(options.sheet)),
      options.name,
      'en',
      options.kind === 'tsv' ? '\t' : options.kind === 'json' ? ',' : undefined,
      undefined,
    )
    return { ...opened, sha256: await contentDigest(opened.bytes) }
  },
  digest: (_context: EngineTaskContext, bytes: Uint8Array) => contentDigest(bytes),
  /** A save request planned and written against the session's archive. */
  async planSave(
    context: EngineTaskContext,
    bytes: Uint8Array,
    sheetNames: [string, string][],
    request: WorkbookSaveRequest,
  ): Promise<Uint8Array> {
    const { applyBrowserPlan, browserEntrySource } = await import('./archive-source')
    const client = archiveClient(context)
    const source = await browserEntrySource(client, bytes)
    context.progress()
    const { planWorkbookChanges } = await import('./save-plan')
    const plan = await planWorkbookChanges(source, { sheetNames: new Map(sheetNames) }, request)
    context.progress()
    const written = await applyBrowserPlan(client, bytes, plan)
    context.progress()
    return written
  },
  /** The Office compatibility repair; null when the package needed none. */
  async repair(_context: EngineTaskContext, bytes: Uint8Array): Promise<Uint8Array | null> {
    const { repairPackage } = await import('@gladoffice/ooxml-repair')
    const repaired = await repairPackage(bytes, 'xlsx')
    return repaired === bytes ? null : repaired
  },
}
