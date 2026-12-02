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
import { FIXED_PARTS } from './fixed-parts'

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

/** Office's own camel-case spellings, which carry capitals in a well-spelled package. */
const STANDARD_SPELLINGS =
  /\[Content_Types\]|docProps\/|sharedStrings|calcChain|customXml|itemProps|vbaProject|pivot(?:Table|Cache(?:Definition|Records)?)s?|threadedComments?|printerSettings|externalLinks?|ctrlProps?|vmlDrawing|richData|rdRichValue\w*|richValue\w*|slicerCaches?|timelineCaches?|queryTables?|webExtensions?|activeX|featurePropertyBag|namedSheetViews?/g
/** a capital letter beyond the standard spellings: the mark of a part name spelled otherwise */
const oddCapital = (name: string) => /[A-Z]/.test(name.replace(STANDARD_SPELLINGS, ''))

/**
 * The workbook with each ZIP entry spelled as the reader opens it (part-case.ts); null
 * when no entry needed it. Only a package without the exact content-types name, or with
 * an odd capital in an entry name or in a target of its root or workbook relationships,
 * reads its relationship parts (the two relationship parts are read for the check).
 */
export async function partCaseFixed(
  bytes: Uint8Array,
  readEntries: (bytes: Uint8Array, names: readonly string[]) => Promise<BytesEntry[]>,
): Promise<Uint8Array | null> {
  const names = zipNames(bytes)
  // not a ZIP the names can be read from: the engine's open reports it
  if (!names.length) return null
  const decoder = new TextDecoder()
  const read = async (wanted: readonly string[]) =>
    new Map(
      (await readEntries(bytes, wanted)).map((entry) => [entry.name, decoder.decode(entry.bytes)]),
    )
  // a fixed-name part spelled otherwise (`xl/sharedstrings.xml`): the standard spellings
  // oddCapital passes over are exactly the capitals it lacks
  const fixedFolded = new Map([...FIXED_PARTS.keys()].map((name) => [name.toLowerCase(), name]))
  let mayDiffer =
    !names.includes('[Content_Types].xml') ||
    names.some(oddCapital) ||
    names.some((name) => {
      const fixed = fixedFolded.get(name.toLowerCase())
      return fixed !== undefined && fixed !== name
    })
  if (!mayDiffer) {
    // lowercase entries a relationship names with capitals (`worksheets/Sheet1.xml`)
    const top = ['_rels/.rels', 'xl/_rels/workbook.xml.rels'].filter((name) => names.includes(name))
    const targets = [...(await read(top)).values()].flatMap((xml) =>
      [...xml.matchAll(/\bTarget\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2] ?? ''),
    )
    mayDiffer = targets.some(oddCapital)
  }
  if (!mayDiffer) return null
  const { partCaseRenames, renameZipEntries } = await import('./part-case')
  const renames = await partCaseRenames(names, read)
  return renames.size ? renameZipEntries(bytes, renames) : null
}

export const sheetsTasks = {
  partCase: (context: EngineTaskContext, bytes: Uint8Array) =>
    partCaseFixed(bytes, archiveClient(context).readEntries),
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
