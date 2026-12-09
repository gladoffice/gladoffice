// SPDX-License-Identifier: Apache-2.0
import {
  EditorNotReadyError,
  type EditorCapture,
  type EditorContext,
  type EditorSaveOptions,
  type OfficeFile,
} from '@gladoffice/platform'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { loadValueFonts } from './lazy-fonts'
import { createBrowserServices } from './browser-services'
import { contentDigest } from '@gladoffice/platform/content-digest'
import { region } from '@gladoffice/platform/region'
import { regionFormats, useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import type { TextOpened, TextOpenOptions } from './engine-tasks'
import type { CsvChoice } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { selectWorkbookSnapshot } from './snapshot-bytes'
import { csvBytes } from './csv-bytes'
import { captureDisplayFrame } from './screen-capture'
import { showConversionProgress } from './convert-progress'
import { getLang, t } from '../renderer/i18n/locale'
import { LEGACY_ENCODING_BY_LANG } from '@gladoffice/platform/text'
import { GLADSHEET_MIMETYPE, isGladsheetPackage } from '@gladoffice/platform/zip-head'
import { hasMacros } from '@gladoffice/ooxml-repair/has-macros'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import type { DelimitedFormat } from '../renderer/csv-export'
import {
  CONVERTED_TYPES,
  GLADSHEET_FOLDER,
  convertThrough,
  isConvertedFormat,
  loadOfficeConvert,
  mimeTypeFor,
  packageFormat,
  sheetsSaveFormats,
  writableFormats,
  type ConvertedFormat,
  type LoadConverter,
  type OpenedFormat,
} from './sheets-converter'
import {
  workbookFileSchema,
  workbookSaveRequestSchema,
  type DesktopApi,
  type WorkbookExportCsvRequest,
  type WorkbookExportPdfRequest,
  type WorkbookFile,
  type WorkbookSaveRequest,
} from '../shared/desktop-api'

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

// Opening an xlsx needs only the engine. The CSV pipeline (with its zip writer), save
// planning, PivotTable parsing and printing load on first use (editors.md, First open).
const csvImport = () => import('@gladoffice/xlsx-gateway/gateway/csv-import')
const printing = () => import('./print-pages')
/** A `.gladsheet` by its name, or a misnamed one by its stored `mimetype` (gladsheet.md). */
const isGladsheet = (file: Pick<OfficeFile, 'name' | 'bytes'>) =>
  /\.gladsheet$/i.test(file.name) || isGladsheetPackage(file.bytes)

/**
 * The GladOffice fonts a read range names, loaded before it paints (docs/spec/fonts.md,
 * Sheets). A failed load (offline) draws in the fallback face, then redraws if the font
 * arrives later.
 */
async function loadRangeFonts(
  result: Awaited<ReturnType<DesktopApi['readWorkbookRange']>>,
  styles: WorkbookFile['styles'],
): Promise<void> {
  try {
    const { loadCellFonts, rangeFontUses } = await import('../renderer/gladoffice-fonts')
    await loadCellFonts(rangeFontUses(result, styles))
  } catch {
    // the fonts stay in their fallback faces
  }
}
let printLoaded: typeof import('./print-pages') | undefined

/**
 * A file the engine cannot open as it is, as xlsx (docs/spec/architecture.md, File
 * formats). xls and ods go through the office converter (`toXlsx`, styles kept) and stay
 * the file itself (its id and name, so Save writes them back in their own format) when
 * `keeps` says the converter writes that format back here (editors/spreadsheet.md). Else
 * the result is a new xlsx copy, so its first save asks where and the original stays as
 * it was: xls and ods the converter only reads, those it cannot run for, and xlsb,
 * through the engine's calamine converter (values, formulas, date formats), and Numbers,
 * which only the converter reads (docs/spec/viewers.md, More formats). CSV and TSV
 * keep their identity through the engine's text import, which builds the sheet itself
 * (editors/spreadsheet.md, Large CSVs), so the result carries the raw bytes the engine worker decodes
 * and opens; JSON does too, opened as the CSV of its records, and JSON that is not a
 * table fails to open (docs/spec/conversions.md, 6). Anything else opens as it is.
 */
async function importable(
  file: OfficeFile,
  client: XlsxWorkerClient,
  toXlsx: (bytes: Uint8Array, from: OpenedFormat) => Promise<Uint8Array | null>,
  keeps: (format: ConvertedFormat) => Promise<boolean> = async () => false,
): Promise<Source> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const stem = file.name.replace(/\.[^.]+$/, '')
  let bytes: Uint8Array | undefined
  // a .gladsheet opens as the Excel package it holds, itself (its id and name, so Save
  // writes a .gladsheet again); the codec loads only now (docs/spec/gladsheet.md)
  if (isGladsheet(file)) {
    const { openGladsheet } = await import('./gladsheet-format')
    const { xlsx, review, newer } = openGladsheet(file.bytes)
    return {
      file: { ...file, bytes: xlsx },
      generated: true,
      review,
      converted: true,
      ...(newer ? { newer } : {}),
    }
  }
  if (isConvertedFormat(extension)) {
    const converted = await toXlsx(file.bytes, extension)
    if (converted && (await keeps(extension)))
      return { file: { ...file, bytes: converted }, generated: true, converted: true }
    bytes = converted ?? (await client.convertWorkbook(file.bytes))
  } else if (extension === 'numbers') bytes = (await toXlsx(file.bytes, 'numbers')) ?? undefined
  else if (extension === 'xlsb') bytes = await client.convertWorkbook(file.bytes)
  else if (extension === 'csv' || extension === 'tsv' || extension === 'json') {
    // Excel names the sheet after the file; a sheet name has at most 31 characters
    const sheet =
      stem
        .replace(/[\\/?*[\]:]/g, ' ')
        .slice(0, 31)
        .trim() || t('appDefaultSheet', { n: 1 })
    // the engine worker decodes, converts and encodes the text (spreadsheet.md, Off the
    // page); a JSON list opens as the CSV of its records (docs/spec/conversions.md, 6)
    const options = {
      kind: extension,
      name: file.name,
      sheet,
      charset: LEGACY_ENCODING_BY_LANG[getLang()],
    } as const
    return {
      file: { ...file, mimeType: mimeTypeFor(extension) },
      csv: { raw: file.bytes, options },
    }
  }
  if (!bytes) return { file }
  return {
    generated: true,
    file: {
      id: crypto.randomUUID(),
      name: `${stem}.xlsx`,
      bytes,
      mimeType: MIME,
      lastModified: Date.now(),
    },
    converted: true,
  }
}

/** A CSV, TSV or JSON file the engine worker opens from its raw bytes. */
interface CsvSource {
  raw: Uint8Array
  options: TextOpenOptions
}
/** What a workbook opens from: its file, or for a CSV the text it is built from. */
interface Source {
  generated?: boolean
  /** The intermediate package written by a split save. */
  saved?: boolean
  file: OfficeFile
  csv?: CsvSource | undefined
  /** a merged .gladsheet's cells to review (docs/spec/gladsheet.md, The check on open) */
  review?: string[]
  /** a newer GladOffice's .gladsheet: read-only until Save As (docs/spec/shell.md) */
  newer?: boolean
  /** converted from another format (or a .gladsheet with its cache sidecar): its stored
   * formula values are not Excel's, so every save leaves them out (spreadsheet.md,
   * Conversions) */
  converted?: boolean
}

type Session = {
  officeInput: Uint8Array | null
  file: OfficeFile
  metadata: WorkbookFile
  sheetNames: Map<string, string>
  /** a CSV session reopens from its raw bytes: its package's sheet may exceed the part limit */
  csv?: CsvSource | undefined
}
/**
 * The engine's open result plus what the browser knows about the file, checked strictly.
 * `sha256` is the file's hash when the worker computed it.
 */
export async function workbookMetadata(
  raw: Record<string, unknown>,
  file: Pick<OfficeFile, 'id' | 'name' | 'bytes'>,
  isNew = false,
  sha256?: string,
): Promise<WorkbookFile> {
  return workbookFileSchema.parse({
    ...raw,
    name: file.name,
    path: file.id,
    sha256: sha256 ?? (await contentDigest(file.bytes)),
    fileBytes: file.bytes.byteLength,
    readOnly: false,
    unsavedNew: isNew,
  })
}

export { csvBytes }

/** The text formats that hold the active sheet's values only. */
type TextFormat = DelimitedFormat | 'json'
const isTextFormat = (format: string | undefined): format is TextFormat =>
  format === 'csv' || format === 'tsv' || format === 'json'

/** @public tests reach it through `import()` types */
export interface SheetsBridgeOptions {
  /** the office converter, loaded on use (replaced in tests) */
  converter?: LoadConverter
  /** where the converter's progress shows; without it a conversion runs unseen */
  container?: HTMLElement
  delimited?: {
    /** Commit the current cell editor and inspect the live model for lost features. */
    prepare(): Promise<boolean>
    choose(format: TextFormat): Promise<'keep' | 'xlsx' | 'cancel'>
    /** the active sheet as text in `format` (JSON's writer loads on use) */
    request(
      format: TextFormat,
    ): WorkbookExportCsvRequest | string | null | Promise<WorkbookExportCsvRequest | string | null>
    /** a partly loaded workbook loads in full; an AI's or a batch's Save As waits for it */
    fullLoad?(): Promise<void>
  }
}

export async function createSheetsBridge(
  context: EditorContext,
  { converter = loadOfficeConvert, container, delimited }: SheetsBridgeOptions = {},
) {
  // Save as type lists xls and ods once the converter is known to write them here; the
  // answer comes while the workbook opens and the shell reads the list once mounted
  const probing = writableFormats(converter)
  const conversions = new AbortController()
  /**
   * One conversion through the office converter, its phase and Cancel over the editor
   * when `visible`. Cancelling (or closing the workbook) fails it with a translated
   * AbortError; null where the converter cannot run.
   */
  const convertWith = async (
    bytes: Uint8Array,
    from: 'xlsx' | OpenedFormat,
    to: 'xlsx' | ConvertedFormat,
    visible: boolean,
    keepAlive?: () => void,
  ): Promise<Uint8Array | null> => {
    const operation = new AbortController()
    const stop = () => operation.abort()
    conversions.signal.addEventListener('abort', stop, { once: true })
    const progress = visible && container ? showConversionProgress(container, stop) : undefined
    // an opening workbook's progress stays in front of the shell's loading screen
    const opening = !!progress && to === 'xlsx'
    if (opening) context.onOpeningProgress?.(true)
    try {
      return await convertThrough(converter, bytes, from, to, {
        signal: operation.signal,
        onProgress: (phase, fraction) => {
          progress?.update(phase, fraction)
          keepAlive?.()
        },
      })
    } catch (error) {
      if (operation.signal.aborted)
        throw new DOMException(t('appSheetsConverterCancelled'), 'AbortError')
      throw error
    } finally {
      conversions.signal.removeEventListener('abort', stop)
      progress?.close()
      if (opening) context.onOpeningProgress?.(false)
    }
  }
  const openConverted = (bytes: Uint8Array, from: OpenedFormat) =>
    convertWith(bytes, from, 'xlsx', true)
  // a dock attachment converts unseen: the workbook is already open
  const attachConverted = (bytes: Uint8Array, from: OpenedFormat) =>
    convertWith(bytes, from, 'xlsx', false)
  const services = createBrowserServices(context)
  /** An export through the shell: its save dialog or a download; false when cancelled. */
  const saveExport = async (name: string, bytes: Uint8Array, mimeType: string) => {
    return context.exportFile({
      id: crypto.randomUUID(),
      name,
      bytes,
      mimeType,
      lastModified: Date.now(),
    })
  }
  /** Export PDF's file: the print layout drawn page by page (pagesToPdf). */
  const renderPdf = async (
    request: WorkbookExportPdfRequest,
    onPage?: (done: number, total: number) => void,
  ) => {
    printLoaded = await printing()
    return printLoaded.pagesToPdf(request, onPage)
  }
  const sessions = new Map<string, Session>()
  const snapshotSessions = new Set<string>()
  const client = new XlsxWorkerClient({
    // the engine with Sheets' own tasks (engine-tasks.ts)
    workerFactory: () =>
      new Worker(new URL('./engine.worker.ts', import.meta.url), {
        type: 'module',
        name: 'gladoffice-xlsx',
      }),
    onFatalError: () => {
      for (const id of snapshotSessions) sessions.delete(id)
      snapshotSessions.clear()
      valuesChangedSessions.clear()
      splitPhases.clear()
      services.emit('onSidecarCrashed')
    },
  })
  let saveTail: Promise<unknown> = Promise.resolve()
  let useOriginal = false
  let queued = true
  let exporting = false
  let closed = false
  /** an edit since the tab opened its file, also one saved since: a reopen asks first */
  let edited = false
  let savePromise: Promise<OfficeFile> | undefined
  let saveResolve: ((file: OfficeFile) => void) | undefined
  let saveReject: ((error: Error) => void) | undefined
  /** A step of the running save finished: the shell's capture timeout restarts. */
  let saveProgress = () => {}
  /** The uncopied bytes the last capture handed out, the key of `lastRepair`. */
  let capturedFrom: Uint8Array | undefined
  /** The last capture's repair: undefined `changed` when the package needed none. */
  let lastRepair: { from: Uint8Array; changed: Uint8Array | undefined } | undefined
  /** the Info chosen in this session; null = the workbook's own (docs/spec/document-info.md) */
  let chosenInfo: DocInfo | null = null
  /** Sessions whose every save leaves formula values out: opened from a conversion, or on
   * the first phase of a split save that changed values. */
  const valuesChangedSessions = new Set<string>()
  /** A split save's second-phase session: the bytes and batch of the first phase. */
  const splitPhases = new Map<
    string,
    {
      original: Uint8Array
      originalGenerated: boolean
      batch: import('@gladoffice/xlsx-gateway/gateway/formula-results').BatchCells
    }
  >()
  const open = async (
    { file, csv, review, newer, generated, saved = false, converted }: Source,
    isNew = false,
  ): Promise<Session> => {
    const officeInput = csv || generated || isNew || saved ? null : file.bytes
    let raw: Record<string, unknown>
    let sha256: string
    // the Region's formats for this workbook (spreadsheet.md, Region formats)
    const code = region()
    useRegionFormats(code)
    if (csv) {
      const opened = await client.run<TextOpened<Record<string, unknown>> | null>(
        'openText',
        [client.hold(csv.raw), { ...csv.options, region: code }],
        { keep: true },
      )
      if (!opened) throw new Error(t('appJsonNotTable'))
      file = { ...file, bytes: opened.bytes }
      sha256 = opened.sha256
      raw = {
        ...opened.metadata,
        ...(opened.truncatedRows > 0 ? { truncatedRows: opened.truncatedRows } : {}),
        ...(opened.truncatedColumns ? { truncatedColumns: true } : {}),
        ...(csv.options.kind === 'json'
          ? {}
          : { textDelimiter: opened.delimiter, delimiterAlternative: opened.alternative }),
        // only Automatic offers comma decimals (spreadsheet.md, CSV decimal separator)
        ...(opened.commaDecimals && csv.options.decimal === undefined
          ? { commaDecimals: true as const }
          : {}),
      }
    } else {
      // the archive crosses once; the hash is the opened file's, taken from the worker's copy
      const digest = client.run<string>('digest', [client.hold(file.bytes)])
      // part names the relationships spell in other letter case (part-case.ts)
      const renamed = await client.run<Uint8Array | null>(
        'partCase',
        [client.hold(file.bytes), saved],
        {
          keep: true,
        },
      )
      if (renamed) file = { ...file, bytes: renamed }
      const opening = client.open<Record<string, unknown>>(
        file.bytes,
        file.name,
        'en',
        regionFormats().shortDate,
        saved,
      )
      ;[raw, sha256] = await Promise.all([opening, digest])
    }
    if (review?.length) raw = { ...raw, reviewCells: review }
    if (newer) raw = { ...raw, newerMinor: true }
    const metadata = await workbookMetadata(raw, file, isNew, sha256)
    const session = {
      officeInput,
      file,
      metadata,
      sheetNames: new Map(metadata.sheets.map((sheet) => [sheet.id, sheet.name])),
      csv,
    }
    sessions.set(metadata.sessionId, session)
    if (converted) valuesChangedSessions.add(metadata.sessionId)
    return session
  }
  let current: Session
  try {
    current = await open(
      (context.file && context.file.bytes.byteLength === 0
        ? {
            file: {
              ...context.file,
              bytes: new Uint8Array(
                await (await csvImport()).blankXlsxBuffer(t('appDefaultSheet', { n: 1 })),
              ),
            },
          }
        : context.file &&
          (await importable(context.file, client, openConverted, async (format) =>
            (await probing).includes(format),
          ))) ?? {
        file: {
          id: crypto.randomUUID(),
          name: 'Untitled spreadsheet.xlsx',
          bytes: new Uint8Array(
            await (await csvImport()).blankXlsxBuffer(t('appDefaultSheet', { n: 1 })),
          ),
          mimeType: MIME,
          lastModified: Date.now(),
        },
      },
      !context.file || context.file.bytes.byteLength === 0,
    )
  } catch (error) {
    client.dispose()
    services.dispose()
    throw error
  }

  /**
   * A tab opened from a .gladsheet saves one again, encoded with the files it opened or
   * last saved as `previous`, so its ids carry over (docs/spec/gladsheet.md, Save).
   */
  let gladsheetSaved =
    context.file?.bytes.byteLength && isGladsheet(context.file) ? context.file.bytes : undefined

  // The live viewport and cumulative journal continue to address this original
  // session. A snapshot session exists only for the second phase of a split save
  // and never replaces the live model.
  let serializedFile = current.file
  const sessionFor = (id: string) => {
    const session = sessions.get(id)
    if (!session || closed) throw new Error('This workbook session is no longer open.')
    return session
  }
  /**
   * The last archive a save request wrote, by its request and source bytes: the same
   * journal against the same bytes writes the same archive, so a Save right after the
   * recovery capture of the same edits takes its bytes (spreadsheet.md, Large CSVs).
   */
  let lastWrite: { from: Uint8Array; request: string; bytes: Uint8Array } | undefined
  /** Applies a save request to its session's bytes; the shell writes the result. */
  const write = async (raw: WorkbookSaveRequest) => {
    const request = workbookSaveRequestSchema.parse(raw)
    const sourceSession = sessionFor(request.sessionId)
    const from = sourceSession.file.bytes
    const key = request.reopen ? undefined : JSON.stringify(request)
    let bytes: Uint8Array
    if (key !== undefined && lastWrite?.from === from && lastWrite.request === key) {
      bytes = lastWrite.bytes
      saveProgress()
    } else {
      // planned and written in the engine worker, against the archive it holds
      // (spreadsheet.md, Off the page); each step reports
      bytes = await client.run<Uint8Array>(
        'planSave',
        [
          client.hold(from),
          [...sourceSession.sheetNames],
          request,
          sourceSession.officeInput === null,
          regionFormats().shortDate,
        ],
        { keep: true, onProgress: () => saveProgress() },
      )
      lastWrite = key === undefined ? undefined : { from, request: key, bytes }
    }
    // A save that changes what formulas may read leaves every formula without its cached
    // value, a recovery capture's too (spreadsheet.md, Formula results in the saved file).
    // A first phase of a split save that changed values marks the session it opens, so
    // the last phase, or any later save from those bytes, strips them.
    const { changesValues, requestBatch, withoutFormulaValues } = await import('./formula-results')
    const changed = changesValues(request) || valuesChangedSessions.has(request.sessionId)
    // the bytes this save started from and what it did; the second phase of a split save
    // carries the first phase's (spreadsheet.md, Former spills come from the original sheet)
    const before = splitPhases.get(request.sessionId) ?? {
      original: from,
      originalGenerated: sourceSession.officeInput === null,
      batch: requestBatch(request, sourceSession.sheetNames),
    }
    if (!request.reopen && changed) {
      // the planner wrote these bytes
      bytes = await withoutFormulaValues(client, bytes, { ...before, generated: true })
      saveProgress()
    }
    serializedFile = { ...sourceSession.file, bytes, lastModified: Date.now() }
    if (!request.reopen) return {}
    const next = await open({ file: serializedFile, saved: true })
    snapshotSessions.add(next.metadata.sessionId)
    splitPhases.set(next.metadata.sessionId, before)
    if (changed) valuesChangedSessions.add(next.metadata.sessionId)
    return { file: next.metadata }
  }
  /** Opens merge sources; when one fails, the others are closed again. */
  const openSources = async (sources: Source[]): Promise<WorkbookFile[]> => {
    const results = await Promise.allSettled(sources.map((source) => open(source)))
    const failed = results.find((result) => result.status === 'rejected')
    if (!failed)
      return results.map((result) => (result as PromiseFulfilledResult<Session>).value.metadata)
    for (const result of results) {
      if (result.status !== 'fulfilled') continue
      const { sessionId } = result.value.metadata
      sessions.delete(sessionId)
      await client.close(sessionId).catch(() => undefined)
    }
    throw failed.reason
  }
  const api = {
    ...services.api,
    selectWorkbook: async () => {
      if (queued) {
        queued = false
        return current.metadata
      }
      window.dispatchEvent(new CustomEvent('gladoffice-open-request'))
      return null
    },
    hasQueuedWorkbook: async () => queued,
    selectWorkbooksForMerge: async () =>
      openSources(
        (
          await context.platform.files.open({ accept: ['.xlsx'], multiple: true, record: false })
        ).map((file) => ({ file })),
      ),
    // Dock attachments arrive as bytes; csv/tsv/xls convert like a normal open.
    openWorkbookFilesForMerge: async (files: { name: string; bytes: Uint8Array }[]) =>
      openSources(
        await Promise.all(
          files.map((file) =>
            importable(
              {
                id: crypto.randomUUID(),
                name: file.name,
                bytes: file.bytes,
                mimeType: MIME,
                lastModified: Date.now(),
              },
              client,
              attachConverted,
            ),
          ),
        ),
      ),
    reopenWorkbook: async (id: string) => {
      // Recover from the same immutable input the cumulative journal targets,
      // not a newer saved snapshot that would replay structural edits twice.
      const original = [...sessions.values()].find(
        (session) => session.file.id === id && !snapshotSessions.has(session.metadata.sessionId),
      )
      const file = original?.file ?? (await context.platform.files.get(id))
      if (!file) return null
      const reopened = await open(
        { file, csv: original?.csv, generated: original?.officeInput === null },
        original?.metadata.unsavedNew === true,
      )
      if (original === current) {
        sessions.delete(current.metadata.sessionId)
        current = reopened
      }
      return reopened.metadata
    },
    /** Reopen as… and the CSV notices (spreadsheet.md, CSV delimiter) */
    reopenText: async (choice: CsvChoice) => {
      const { csv, file } = current
      if (!csv || (edited && !(await context.platform.dialogs.confirm(t('appCsvReopenAsk')))))
        return null
      current = await open({ file, csv: { ...csv, options: { ...csv.options, ...choice } } })
      serializedFile = current.file
      edited = false
      return current.metadata
    },
    readWorkbookRange: async (request: Parameters<DesktopApi['readWorkbookRange']>[0]) => {
      const session = sessionFor(request.sessionId)
      const result =
        await client.readRange<Awaited<ReturnType<DesktopApi['readWorkbookRange']>>>(request)
      await Promise.all([loadValueFonts(result), loadRangeFonts(result, session.metadata.styles)])
      return result
    },
    readWorkbookFormulas: (request: Parameters<DesktopApi['readWorkbookFormulas']>[0]) => {
      sessionFor(request.sessionId)
      return client.readFormulaCells<Awaited<ReturnType<DesktopApi['readWorkbookFormulas']>>>(
        request,
      )
    },
    recalcWorkbook: async (request: Parameters<DesktopApi['recalcWorkbook']>[0]) => {
      const session = sessionFor(request.sessionId)
      type Cell = Awaited<ReturnType<DesktopApi['recalcWorkbook']>>['cells'][number]
      const result = await client.recalcCells<{
        cells: (Omit<Cell, 'sheetId'> & { sheet: string })[]
      }>({
        sessionId: request.sessionId,
        edits: request.edits.map(({ sheetId, ...edit }) => ({
          ...edit,
          sheet: session.sheetNames.get(sheetId)!,
        })),
        reads: request.reads.map(({ sheetId, ...read }) => ({
          ...read,
          sheet: session.sheetNames.get(sheetId)!,
        })),
      })
      const sheetIds = new Map([...session.sheetNames].map(([id, name]) => [name, id]))
      return {
        cells: result.cells.map(({ sheet, ...cell }) => ({
          ...cell,
          sheetId: sheetIds.get(sheet)!,
        })),
      }
    },
    readWorkbookMedia: (request: Parameters<DesktopApi['readWorkbookMedia']>[0]) => {
      sessionFor(request.sessionId)
      return client.readMedia<Awaited<ReturnType<DesktopApi['readWorkbookMedia']>>>(request)
    },
    readPivotDefinition: async (request: Parameters<DesktopApi['readPivotDefinition']>[0]) => {
      const s = sessionFor(request.sessionId)
      // the archive reader and its part parsers load with the first pivot read, out of
      // Sheets' first open (the save loads them in engine-tasks.ts)
      const [{ browserEntrySource }, { parsePivotDefinition }] = await Promise.all([
        import('./archive-source'),
        import('@gladoffice/xlsx-gateway/gateway/xlsx-pivot'),
      ])
      const source = await browserEntrySource(client, s.file.bytes)
      return parsePivotDefinition(
        await source.readText(request.path),
        await source.readText(request.cachePath),
      )
    },
    saveWorkbookEdits: write,
    closeWorkbook: async (id: string) => {
      if (id === current.metadata.sessionId) return
      sessions.delete(id)
      valuesChangedSessions.delete(id)
      splitPhases.delete(id)
      await client.close(id)
    },
    notifyPendingEdits: (count: number) => {
      edited ||= count > 0
      if (count > 0) context.onDirty(true)
    },
    reportCloseSaveResult: (ok: boolean, reason?: string) => {
      if (!exporting) return
      // the editor's reason reaches the shell (a recovery copy's notice says why)
      if (!ok) return saveReject?.(new Error(reason || t('appSaveSerializeFailed')))
      // nothing edited: the original bytes, without their values when the workbook was
      // converted from another format (spreadsheet.md, Conversions)
      if (useOriginal && valuesChangedSessions.has(current.metadata.sessionId)) {
        const from = current.file
        void import('./formula-results')
          .then(({ withoutFormulaValues }) =>
            withoutFormulaValues(client, from.bytes, {
              generated: current.officeInput === null,
            }),
          )
          .then((bytes) => {
            serializedFile = { ...from, bytes }
            capturedFrom = bytes
            saveResolve?.(selectWorkbookSnapshot(current.file, serializedFile, false))
          })
          .catch((error: unknown) => saveReject?.(error as Error))
        return
      }
      capturedFrom = (useOriginal ? current.file : serializedFile).bytes
      saveResolve?.(selectWorkbookSnapshot(current.file, serializedFile, useOriginal))
    },
    readLocalImage: async ({ path }: { path: string }) => {
      const image = await services.readImage(path)
      if (!image) throw new Error('Image attachment is unavailable.')
      return image
    },
    captureScreenSource: captureDisplayFrame,
    exportPdf: async (request: WorkbookExportPdfRequest) => {
      const { bytes, substituted } = await renderPdf(request)
      return (await saveExport(request.fileName, bytes, 'application/pdf'))
        ? {
            canceled: false as const,
            path: request.fileName,
            ...(substituted.length ? { substitutedFonts: substituted } : {}),
          }
        : { canceled: true as const }
    },
    printWorkbook: async (request: WorkbookExportPdfRequest) => {
      // The browser does not say whether the dialog printed or was closed.
      printLoaded = await printing()
      await printLoaded.printPages(request)
      return { ok: true as const }
    },
    exportCsv: async (request: WorkbookExportCsvRequest) => {
      const mimeType = /\.tsv$/i.test(request.fileName) ? 'text/tab-separated-values' : 'text/csv'
      return (await saveExport(request.fileName, csvBytes(request.content), mimeType))
        ? { canceled: false as const, path: request.fileName }
        : { canceled: true as const }
    },
    exportHtml: async (request: WorkbookExportCsvRequest) =>
      (await saveExport(request.fileName, new TextEncoder().encode(request.content), 'text/html'))
        ? { canceled: false as const, path: request.fileName }
        : { canceled: true as const },
  }
  for (const name of ['onSidecarCrashed', 'onCloseSaveRequest'])
    Object.assign(api, {
      [name]: (handler: (value: unknown) => void) => services.subscribe(name, handler),
    })
  Object.assign(window, {
    desktopApi: api as unknown as DesktopApi,
    gladofficeWeb: {
      useOriginalBytes: () => {
        useOriginal = true
      },
      runSave: <T>(run: () => Promise<T>): Promise<T> => {
        const result = saveTail
          .catch(() => undefined)
          .then(run)
          .finally(async () => {
            const released = [...snapshotSessions]
            snapshotSessions.clear()
            for (const id of released) {
              sessions.delete(id)
              valuesChangedSessions.delete(id)
              splitPhases.delete(id)
              await client.close(id).catch(() => undefined)
            }
          })
        saveTail = result
        return result
      },
      get serializing() {
        return exporting
      },
    },
  })
  context.onTitle(current.file.name)
  // an .xlsb (or a format the converter only reads) opened as a new .xlsx copy
  if (context.file?.bytes.byteLength && current.file.id !== context.file.id)
    context.onOpenedAsCopy?.()
  // a newer GladOffice's file is never saved over: the first Save is a Save As
  if (current.metadata.newerMinor) context.onSaveAsFirst?.()
  // fonts the cells name that draw in another face, for the shell's notice (fonts.md);
  // a new workbook and a CSV carry the app's own fonts
  if (context.onFontReport && context.file?.bytes.byteLength && !current.csv) {
    const families = current.metadata.styles.flatMap((s) => (s.fontFamily ? [s.fontFamily] : []))
    void import('../renderer/font-report')
      .then(({ cellFontReport }) => cellFontReport(families))
      .then((fonts) => fonts.length && context.onFontReport?.(fonts))
      .catch(() => {})
  }
  // A new workbook starts clean, like every other editor's new document: closing it
  // untouched asks nothing.
  context.onDirty(false)
  const saved = (event: Event) => {
    const detail = (event as CustomEvent<{ file: OfficeFile }>).detail
    const { id, name, mimeType } = detail.file
    current.file = { ...current.file, id, name, mimeType }
    serializedFile = { ...serializedFile, id, name, mimeType }
    // the .gladsheet as written: the next save carries its ids
    const { bytes } = detail.file
    if (bytes instanceof Uint8Array && isGladsheetPackage(bytes)) gladsheetSaved = bytes
  }
  window.addEventListener('gladoffice-save-complete', saved)
  /** The workbook as xlsx (or xlsm) bytes, from the renderer's save path. */
  const capture = async (options?: EditorSaveOptions): Promise<OfficeFile> => {
    if (savePromise) return savePromise
    if (queued) {
      // the editor has not shown it yet: the file as opened, without converted values
      const stripped = valuesChangedSessions.has(current.metadata.sessionId)
        ? await (
            await import('./formula-results')
          ).withoutFormulaValues(client, current.file.bytes, {
            generated: current.officeInput === null,
          })
        : undefined
      // the repair runs on the bytes handed out (Codex review 12)
      capturedFrom = stripped ?? current.file.bytes
      return { ...current.file, bytes: stripped ?? current.file.bytes.slice() }
    }
    exporting = true
    useOriginal = false
    savePromise = new Promise<OfficeFile>((resolve, reject) => {
      saveResolve = resolve
      saveReject = reject
    })
    // A save that stops moving for a minute gives up; a large workbook that keeps
    // finishing steps reports them, so the shell's own timeout restarts too.
    let timer: ReturnType<typeof setTimeout> | undefined
    saveProgress = () => {
      clearTimeout(timer)
      timer = setTimeout(
        () => saveReject?.(new Error('The editor did not finish saving. Your work remains open.')),
        60000,
      )
      options?.onProgress?.()
    }
    saveProgress()
    services.emit('onCloseSaveRequest', { background: options?.background === true })
    try {
      return await savePromise
    } finally {
      clearTimeout(timer)
      saveProgress = () => {}
      exporting = false
      savePromise = undefined
      saveResolve = undefined
      saveReject = undefined
    }
  }
  const writable = await probing
  return {
    /**
     * The workbook in the chosen format (Save As), else in its own: a workbook opened or
     * saved as xls or ods keeps saving in it, recovery captures included (editors.md).
     * Those two are the xlsx converted; each converter step keeps the shell's save alive.
     * CSV/TSV use the text exporter after the loss choice; recovery stays an xlsx.
     */
    save: async (options?: EditorSaveOptions): Promise<EditorCapture> => {
      let switchToXlsx = false
      const own = gladsheetSaved ? 'gladsheet' : current.file.name.split('.').pop()?.toLowerCase()
      let target =
        options?.format ??
        (own === 'gladsheet' || isConvertedFormat(own) || isTextFormat(own)
          ? own
          : packageFormat(current.file.name))
      // the folder form of .gladsheet is encoded as .gladsheet; the shell writes the folder
      if (target === GLADSHEET_FOLDER) target = 'gladsheet'
      if (isTextFormat(target)) {
        if (options?.background) target = 'xlsx'
        else {
          if (!delimited) throw new Error(t('appSaveFailed'))
          const loss = await delimited.prepare()
          // an AI's or a batch's save asks nothing: the text keeps what it can (agent-rpc.md)
          const choice = loss && !options?.agent ? await delimited.choose(target) : 'keep'
          if (choice === 'cancel') throw new DOMException('', 'AbortError')
          if (choice === 'xlsx') {
            target = 'xlsx'
            switchToXlsx = true
          } else {
            if (options?.agent) await delimited.fullLoad?.()
            const request = await delimited.request(target)
            if (typeof request === 'string') throw new Error(request)
            // no sheet yet (the controller or Univer still starting): not ready, so a
            // batch's hidden host asks again (spreadsheet.md, Formats and output)
            if (!request) throw new EditorNotReadyError('The workbook is still opening.')
            return {
              ...current.file,
              name: options?.format
                ? `${current.file.name.replace(/\.[^.]+$/, '')}.${target}`
                : current.file.name,
              // JSON is UTF-8 without a byte-order mark (RFC 8259)
              bytes:
                target === 'json'
                  ? new TextEncoder().encode(request.content)
                  : csvBytes(request.content),
              mimeType: mimeTypeFor(target),
              lastModified: Date.now(),
            }
          }
        }
      }
      capturedFrom = undefined
      const captured = await capture(options)
      // the last step: what Excel would refuse or repair is fixed (architecture.md, Office
      // compatibility on save); the same bytes again take the last repair's result
      const from = capturedFrom
      let repaired: Uint8Array
      if (from && lastRepair?.from === from)
        repaired = lastRepair.changed?.slice() ?? captured.bytes
      else {
        // in the engine worker, on the bytes it already holds (spreadsheet.md, Off the page)
        const changed = await client.run<Uint8Array | null>('repair', [
          client.hold(from ?? captured.bytes),
          current.officeInput ? client.hold(current.officeInput) : null,
        ])
        repaired = changed ?? captured.bytes
        lastRepair = from ? { from, changed: changed?.slice() } : undefined
      }
      // an .xlsx never holds a VBA project: Save As xlsx (or xls, ods through the converter)
      // from a workbook with macros drops them (docs/spec/gladsheet.md, Macros; Save as type
      // shows the macros notice)
      if ((target === 'xlsx' || isConvertedFormat(target)) && hasMacros(repaired)) {
        const { dropMacros } = await import('@gladoffice/ooxml-repair')
        repaired = await dropMacros(repaired, { generated: true })
      }
      // the Info chosen in this session, after the repair (docs/spec/document-info.md, Editors)
      if (chosenInfo) {
        const { writeDocInfo } = await import('@gladoffice/ooxml-repair/doc-info-write')
        repaired = await writeDocInfo(repaired, 'xlsx', chosenInfo, true)
      }
      // the workbook as written must pass a fresh open, a recovery copy's too: else this
      // capture is refused with the reason and the previous recovery copy stays
      const { assertReopens } = await import('./reopen-check')
      assertReopens(repaired)
      const file = { ...captured, bytes: repaired }
      const name = `${file.name.replace(/\.[^.]+$/, '')}.${target}`
      if (target === 'gladsheet') {
        // a save by the person marks the check's review issues as reviewed; a recovery
        // copy does not (docs/spec/gladsheet.md, The check on open)
        const { encodeGladsheet } = await import('./gladsheet-format')
        const encoded = encodeGladsheet(
          file.bytes,
          gladsheetSaved,
          !options?.background,
          chosenInfo,
        )
        // the bytes written are checked too (the xlsx above is what reopening rebuilds)
        assertReopens(encoded)
        return {
          ...file,
          name: options?.format ? name : file.name,
          bytes: encoded,
          mimeType: GLADSHEET_MIMETYPE,
          lastModified: Date.now(),
        }
      }
      if (!isConvertedFormat(target))
        return options?.format || isTextFormat(own)
          ? {
              ...file,
              name,
              mimeType: mimeTypeFor(target),
              ...(switchToXlsx ? { saveAsFormat: 'xlsx' } : {}),
            }
          : file
      const bytes = await convertWith(
        file.bytes,
        'xlsx',
        target,
        !options?.background,
        options?.onProgress,
      )
      if (!bytes) throw new Error(t('appSheetsConverterUnavailable'))
      // the converted file as written: an .ods is a ZIP, an .xls only has a length to check
      assertReopens(bytes, target === 'ods')
      return {
        ...file,
        name,
        bytes,
        mimeType: CONVERTED_TYPES[target],
        lastModified: Date.now(),
      }
    },
    // File › Document properties' Info (docs/spec/document-info.md, Editors)
    docInfo: {
      read: async (): Promise<DocInfo> => {
        if (chosenInfo) return chosenInfo
        // a .gladsheet's in full: roles, license, every language (docs/spec/gladsheet.md, Info)
        if (gladsheetSaved) {
          const { gladsheetInfo } = await import('./gladsheet-format')
          return gladsheetInfo(gladsheetSaved)
        }
        const { readDocInfo } = await import('@gladoffice/ooxml-repair/doc-info')
        // in the engine worker, with the session's own limits (a large CSV's package)
        const parts = await client.run<{ name: string; bytes: Uint8Array }[]>('docInfoParts', [
          client.hold(current.file.bytes),
          current.officeInput === null,
        ])
        return readDocInfo(new Map(parts.map((entry) => [entry.name, entry.bytes])))
      },
      choose(info: DocInfo): void {
        chosenInfo = info
        context.onDirty(true)
      },
    },
    saveFormats: () =>
      sheetsSaveFormats(current.file.name, writable, hasMacros(current.file.bytes)),
    // what Export PDF and Export CSV write, for the workspace control's export
    renderPdf,
    csvBytes,
    dispose: () => {
      closed = true
      conversions.abort()
      saveReject?.(new Error('Workbook closed.'))
      client.dispose()
      services.dispose()
      sessions.clear()
      snapshotSessions.clear()
      valuesChangedSessions.clear()
      splitPhases.clear()
      printLoaded?.removePrintFrame()
      window.removeEventListener('gladoffice-save-complete', saved)
    },
  }
}
