// SPDX-License-Identifier: Apache-2.0
// What Sheets runs in its engine worker next to the engine (docs/spec/editors/spreadsheet.md,
// Off the page): a CSV's decode and open, a workbook's hash, the save plan and the Office
// compatibility repair. Nothing here touches the DOM; the heavy modules load on first use,
// so the worker's first open loads only the engine.
import type { EngineTaskContext } from '@gladoffice/xlsx-wasm'
import type { ArchiveEntry, BytesEntry, CsvOpenResult, SheetRows } from '@gladoffice/xlsx-wasm'
import type { WorkbookSaveRequest } from '../shared/desktop-api'
import { zipEntrySizes, zipNames } from '@gladoffice/platform/zip-names'
import { partPath } from '@gladoffice/platform/part-path'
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

/** a relationship part, in any letter case; $1$2 is the part it belongs to */
const RELS_PART = /(^|\/)_rels\/([^/]*)\.rels$/i
/** the largest relationship part the check reads */
const RELS_SCAN_LIMIT = 4 * 1024 * 1024

/**
 * The workbook with each ZIP entry spelled as the reader opens it (part-case.ts); null
 * when no entry needed it. The check reads the package's relationship parts: only a
 * package without the exact content-types name, with a fixed-name part spelled otherwise,
 * with a relationship part spelled otherwise than its part, or with a relationship target
 * that names an entry only in another letter case loads the part-name pass. Relationship
 * parts over 4 MiB are read by neither. The scan for targets is a quick one (a target in a comment counts too,
 * and one with an XML escape always sends the package on): it only decides whether the
 * exact pass, which reads the parts as XML, runs.
 */
export async function partCaseFixed(
  bytes: Uint8Array,
  readEntries: (bytes: Uint8Array, names: readonly string[]) => Promise<BytesEntry[]>,
): Promise<Uint8Array | null> {
  const names = zipNames(bytes)
  // not a ZIP the names can be read from: the engine's open reports it
  if (!names.length) return null
  const decoder = new TextDecoder()
  // a relationship part over the limit is never read here (Office's own are far smaller;
  // the open validates it as a stream), so it cannot stop an open the engine accepts
  const sizes = zipEntrySizes(bytes)
  const readable = (name: string) =>
    !RELS_PART.test(name) || (sizes.get(name) ?? 0) <= RELS_SCAN_LIMIT
  const read = async (wanted: readonly string[]) =>
    new Map(
      (await readEntries(bytes, wanted.filter(readable))).map((entry) => [
        entry.name,
        decoder.decode(entry.bytes),
      ]),
    )
  const exact = new Set(names)
  const folded = new Set(names.map((name) => name.toLowerCase()))
  // a fixed-name part spelled otherwise (`xl/sharedstrings.xml`)
  const fixedFolded = new Map([...FIXED_PARTS.keys()].map((name) => [name.toLowerCase(), name]))
  let mayDiffer =
    !exact.has('[Content_Types].xml') ||
    names.some((name) => {
      const fixed = fixedFolded.get(name.toLowerCase())
      return fixed !== undefined && fixed !== name
    })
  const relsParts = names.filter((name) => RELS_PART.test(name))
  // a relationship part spelled otherwise than its part (`_rels/Sheet1.xml.rels` for
  // `sheet1.xml`) or its folder (`_RELS/`)
  mayDiffer ||= relsParts.some((rels) => {
    const owner = rels.replace(RELS_PART, '$1$2')
    return (
      !/(^|\/)_rels\//.test(rels) ||
      (owner !== '' && !exact.has(owner) && folded.has(owner.toLowerCase()))
    )
  })
  if (!mayDiffer) {
    // an entry a relationship names only in another letter case (`calcChain.xml` stored
    // as `xl/calcchain.xml`), from any relationship part
    for (const [rels, xml] of await read(relsParts)) {
      const source = rels.replace(RELS_PART, '$1$2')
      for (const match of xml.matchAll(/\sTarget\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        const raw = match[1] ?? match[2] ?? ''
        const target = partPath(source, raw.split('#', 1)[0]!)
        if (raw.includes('&') || (target && !exact.has(target) && folded.has(target.toLowerCase())))
          mayDiffer = true
      }
    }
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
