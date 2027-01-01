// SPDX-License-Identifier: Apache-2.0
// What Sheets runs in its engine worker next to the engine (docs/spec/editors/spreadsheet.md,
// Off the page): a CSV's decode and open, a workbook's hash, the save plan, the formula-result
// pass and the Office compatibility repair. Nothing here touches the DOM; the heavy modules load
// on first use, so the worker's first open loads only the engine.
import type { EngineTaskContext } from '@gladoffice/xlsx-wasm'
import type { ArchiveEntry, BytesEntry, CsvOpenResult, SheetRows } from '@gladoffice/xlsx-wasm'
import type { workbookTexts } from '@gladoffice/sheets-core/workbook-texts'
import type { SaveProblems, WorkbookSaveRequest } from '../shared/desktop-api'
import type { withoutFormulaValues } from './formula-results'
import { partCaseTask } from './part-case-task'
import { contentDigest } from '@gladoffice/platform/content-digest'

/** How a text file opens: its kind, its sheet's name and the UI language's legacy charset. */
export interface TextOpenOptions {
  kind: 'csv' | 'tsv' | 'json'
  name: string
  sheet: string
  /** the legacy charset that breaks ties (the UI language's) */
  charset?: string | undefined
  /** Settings › Region, which this worker cannot read (spreadsheet.md, Region formats) */
  region?: string | undefined
  /** chosen by hand (Reopen as…, the notices' buttons); else the delimiter rule finds it */
  delimiter?: string | undefined
  /** chosen by hand likewise; else the Region's (spreadsheet.md, CSV decimal separator) */
  decimal?: string | undefined
}
/** A text file opened as a workbook: the engine's result and the package's SHA-256. */
export type TextOpened<T = unknown> = CsvOpenResult<T> & {
  sha256: string
  /** a JSON file that a save of its table would write less over (json-table.ts, jsonSavesWhole) */
  partialJson?: true
  /** the encoding in which some of its bytes are not valid: a save loses them */
  invalidBytes?: string
}
/** The texts of a workbook for a translation (docs/spec/translate-document.md, Workbooks). */
export type WorkbookTexts = Awaited<ReturnType<typeof workbookTexts>>
/** What the formula-result pass is told beside the two archives. */
export type FormulaValueRules = Omit<
  NonNullable<Parameters<typeof withoutFormulaValues>[2]>,
  'original' | 'wholePartBytes'
>
/** A repaired package; `textCut`: a cell's text over Excel's limit was cut in it. */
export type Repaired = { bytes: Uint8Array; textCut: boolean }

/**
 * The archive commands over the engine in this worker: no copy crosses a thread. Each call
 * reports a finished step: at Excel's row limit the array-formula scan took 39 s and the row
 * read 25 s in Firefox under Playwright, one step together and over the one-minute limit of
 * a save that stops moving (bridge.ts)
 */
function archiveClient(context: EngineTaskContext, generated = false) {
  const call = <T>(command: Parameters<EngineTaskContext['call']>[0], ...args: unknown[]) => {
    const result = context.call<T>(command, ...args)
    context.progress()
    return result
  }
  return {
    archiveManifest: async (bytes: Uint8Array, ours = generated) =>
      call<ArchiveEntry[]>('archiveManifest', bytes, ours),
    readEntries: async (bytes: Uint8Array, names: readonly string[], ours = generated) =>
      call<BytesEntry[]>('readEntries', bytes, names, ours),
    readSheetRows: async (bytes: Uint8Array, name: string, rows: readonly number[]) =>
      call<SheetRows>('readSheetRows', bytes, name, rows, generated),
    scanEntries: async (bytes: Uint8Array, names: readonly string[], needle: string) =>
      call<string[]>('scanEntries', bytes, names, needle, generated),
    arrayRanges: async (bytes: Uint8Array, name: string) =>
      call<string[]>('arrayRanges', bytes, name, generated),
    saveArchive: async (bytes: Uint8Array, changes: unknown, ours = true) =>
      // The planner has already read and validated this session archive. Its output can grow.
      call<Uint8Array>('saveArchive', bytes, changes, ours),
  }
}

export const sheetsTasks = {
  /** the workbook with its ZIP entries spelled as its relationships spell them (part-case-task.ts) */
  partCase: partCaseTask,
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
    const { blankXlsxBuffer, decodeCsv } = await import('@gladoffice/xlsx-gateway/glad/csv-import')
    const { TEXT_ENCODING_LABELS } = await import('@gladoffice/platform/text')
    const { regionFormats, useRegionFormats } =
      await import('@gladoffice/sheets-core/region-formats')
    const { regionCsvReading } = await import('@gladoffice/sheets-core/csv-amounts')
    useRegionFormats(options.region)
    const source = decodeCsv(raw, options.charset)
    let text: string | null = source.text
    let partialJson = false
    if (options.kind === 'json') {
      const { jsonSavesWhole, jsonTableCsv } = await import('@gladoffice/sheets-core/json-table')
      partialJson = !jsonSavesWhole(text)
      text = jsonTableCsv(text)
    }
    if (text === null) return null
    // a JSON table's CSV writes its numbers as JavaScript does, whatever the Region
    const reading = options.kind === 'json' ? undefined : regionCsvReading(text, options.decimal)
    const opened = context.call<CsvOpenResult>(
      'openCsv',
      new TextEncoder().encode(text),
      new Uint8Array(await blankXlsxBuffer(options.sheet, reading?.formats)),
      options.name,
      'en',
      options.kind === 'json'
        ? ','
        : (options.delimiter ?? (options.kind === 'tsv' ? '\t' : undefined)),
      reading ? reading.shortDate : regionFormats().shortDate,
      reading?.marks,
    )
    return {
      ...opened,
      sha256: await contentDigest(opened.bytes),
      ...(partialJson ? { partialJson } : {}),
      ...(source.lossy ? { invalidBytes: TEXT_ENCODING_LABELS[source.encoding] } : {}),
    }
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
  /** What a save of the file will refuse, told when it opens. */
  async saveProblems(
    context: EngineTaskContext,
    bytes: Uint8Array,
    sheetNames: [id: string, name: string][],
    generated: boolean,
  ): Promise<SaveProblems> {
    const { browserEntrySource } = await import('./archive-source')
    const { sheetCopyProblems } = await import('@gladoffice/xlsx-gateway/glad/sheet-copy')
    const { packageRefusal } = await import('@gladoffice/xlsx-gateway/glad/workbook-parts')
    const source = await browserEntrySource(archiveClient(context, generated), bytes)
    const problems = await sheetCopyProblems(source)
    const copies = new Map(
      sheetNames.flatMap(([id, name]) => {
        const problem = problems.get(name)
        return problem === undefined ? [] : [[id, problem] as const]
      }),
    )
    return { copies, refused: (await packageRefusal(source)) !== undefined }
  },
  /** A save request planned and written against the session's archive. */
  async planSave(
    context: EngineTaskContext,
    bytes: Uint8Array,
    sheetNames: [string, string][],
    request: WorkbookSaveRequest,
    generated: boolean,
    shortDate: string,
  ): Promise<Uint8Array> {
    // the short date the workbook opened with is written back as builtin 14 (spreadsheet.md,
    // Region formats)
    ;(await import('@gladoffice/xlsx-gateway/shared/short-date')).setSystemShortDate(shortDate)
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
  /** A saved package without its formula values (formula-results.ts); null when it holds none. */
  async withoutFormulaValues(
    context: EngineTaskContext,
    bytes: Uint8Array,
    original: Uint8Array | null,
    rules: FormulaValueRules,
  ): Promise<Uint8Array | null> {
    const { withoutFormulaValues } = await import('./formula-results')
    const stripped = await withoutFormulaValues(archiveClient(context), bytes, {
      ...rules,
      ...(original ? { original } : {}),
    })
    return stripped === bytes ? null : stripped
  },
  async workbookTexts(context: EngineTaskContext, bytes: Uint8Array): Promise<WorkbookTexts> {
    const { browserEntrySource } = await import('./archive-source')
    const { workbookTexts } = await import('@gladoffice/sheets-core/workbook-texts')
    return workbookTexts(await browserEntrySource(archiveClient(context, true), bytes))
  },
  async workbookTextEdits(
    context: EngineTaskContext,
    bytes: Uint8Array,
    given: Record<string, string>,
    lang: string,
  ) {
    const { browserEntrySource } = await import('./archive-source')
    const { workbookTextEdits } = await import('@gladoffice/sheets-core/workbook-texts')
    const source = await browserEntrySource(archiveClient(context, true), bytes)
    return workbookTextEdits(source, given, lang)
  },
  /** The workbook with a translation written into it. */
  async translatedWorkbook(
    context: EngineTaskContext,
    bytes: Uint8Array,
    given: Record<string, string>,
    lang: string,
  ) {
    const { applyBrowserPlan, browserEntrySource } = await import('./archive-source')
    const { workbookTextEdits, workbookTextPlan } =
      await import('@gladoffice/sheets-core/workbook-texts')
    const { planCellEditsToXlsx } = await import('@gladoffice/xlsx-gateway/gateway/xlsx-gateway')
    const client = archiveClient(context, true)
    const source = await browserEntrySource(client, bytes)
    const { edits, tooLong } = await workbookTextEdits(source, given, lang)
    const { cells, sheets, chartEdits, noteStates, pageSetupStates } = workbookTextPlan(edits)
    const none: [] = []
    const plan = await planCellEditsToXlsx(
      source,
      cells,
      none,
      chartEdits,
      sheets,
      none,
      none,
      none,
      none,
      none,
      null,
      none,
      pageSetupStates,
      noteStates,
    )
    return { bytes: await applyBrowserPlan(client, bytes, plan), tooLong }
  },
  /** The Office compatibility repair; null when the package needed none. */
  async repair(
    _context: EngineTaskContext,
    bytes: Uint8Array,
    input: Uint8Array | null,
  ): Promise<Repaired | null> {
    const { repairPackage } = await import('@gladoffice/ooxml-repair')
    let textCut = false
    const repaired = await repairPackage(bytes, 'xlsx', { input, textCut: () => (textCut = true) })
    return repaired === bytes ? null : { bytes: repaired, textCut }
  },
}
