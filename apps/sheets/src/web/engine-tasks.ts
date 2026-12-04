// SPDX-License-Identifier: Apache-2.0
// What Sheets runs in its engine worker next to the engine (docs/spec/editors/spreadsheet.md,
// Off the page): a CSV's decode and open, a workbook's hash, the save plan and the Office
// compatibility repair. Nothing here touches the DOM; the heavy modules load on first use,
// so the worker's first open loads only the engine.
import type { EngineTaskContext } from '@gladoffice/xlsx-wasm'
import type { ArchiveEntry, BytesEntry, CsvOpenResult, SheetRows } from '@gladoffice/xlsx-wasm'
import type { WorkbookSaveRequest } from '../shared/desktop-api'
import { zipNames } from '@gladoffice/platform/zip-names'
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
function archiveClient(context: EngineTaskContext, generated = false) {
  return {
    archiveManifest: async (bytes: Uint8Array) =>
      context.call<ArchiveEntry[]>('archiveManifest', bytes, generated),
    readEntries: async (bytes: Uint8Array, names: readonly string[]) =>
      context.call<BytesEntry[]>('readEntries', bytes, names, generated),
    readSheetRows: async (bytes: Uint8Array, name: string, rows: readonly number[]) =>
      context.call<SheetRows>('readSheetRows', bytes, name, rows, generated),
    scanEntries: async (bytes: Uint8Array, names: readonly string[], needle: string) =>
      context.call<string[]>('scanEntries', bytes, names, needle, generated),
    saveArchive: async (bytes: Uint8Array, changes: unknown) =>
      // The planner has already read and validated this session archive. Its output can grow.
      context.call<Uint8Array>('saveArchive', bytes, changes, true),
  }
}

export const sheetsTasks = {
  /**
   * The workbook with each ZIP entry spelled as its relationship spells it (part-case.ts);
   * null when no entry needed it. Only a package with a capital letter in an entry name
   * (beyond `[Content_Types].xml` and `docProps/`) or without that exact content-types
   * name is read.
   */
  async partCase(
    context: EngineTaskContext,
    bytes: Uint8Array,
    generated = false,
  ): Promise<Uint8Array | null> {
    const names = zipNames(bytes)
    // not a ZIP the names can be read from: the engine's open reports it
    if (!names.length) return null
    const mayDiffer =
      !names.includes('[Content_Types].xml') ||
      names.some((name) =>
        /[A-Z]/.test(name.replace(/^\[Content_Types\]\.xml$/, '').replace(/^docProps\//, '')),
      )
    if (!mayDiffer) return null
    const { partCaseRenames, renameZipEntries } = await import('./part-case')
    const decoder = new TextDecoder()
    const renames = await partCaseRenames(names, async (wanted) => {
      const entries = await archiveClient(context, generated).readEntries(bytes, wanted)
      return new Map(entries.map((entry) => [entry.name, decoder.decode(entry.bytes)]))
    })
    return renames.size ? renameZipEntries(bytes, renames) : null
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
  /** The root relationships and the Document Properties parts they name (document-info.md). */
  async docInfoParts(
    context: EngineTaskContext,
    bytes: Uint8Array,
    generated: boolean,
  ): Promise<BytesEntry[]> {
    const { propertyParts } = await import('@gladoffice/ooxml-repair/doc-info')
    const client = archiveClient(context, generated)
    const names = new Set((await client.archiveManifest(bytes)).map((entry) => entry.name))
    const rels = '_rels/.rels'
    if (!names.has(rels)) return []
    const [root] = await client.readEntries(bytes, [rels])
    const wanted = Object.values(propertyParts(new TextDecoder().decode(root!.bytes))).filter(
      (name) => names.has(name),
    )
    return [root!, ...(wanted.length ? await client.readEntries(bytes, wanted) : [])]
  },
  /** A save request planned and written against the session's archive. */
  async planSave(
    context: EngineTaskContext,
    bytes: Uint8Array,
    sheetNames: [string, string][],
    request: WorkbookSaveRequest,
    generated: boolean,
  ): Promise<Uint8Array> {
    const { applyBrowserPlan, browserEntrySource } = await import('./archive-source')
    const client = archiveClient(context, generated)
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
  async repair(
    _context: EngineTaskContext,
    bytes: Uint8Array,
    input: Uint8Array | null,
  ): Promise<Uint8Array | null> {
    const { repairPackage } = await import('@gladoffice/ooxml-repair')
    const repaired = await repairPackage(bytes, 'xlsx', { input })
    return repaired === bytes ? null : repaired
  },
}
