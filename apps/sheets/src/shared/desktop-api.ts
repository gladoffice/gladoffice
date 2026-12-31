// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The desktop bridge contract: its wire schemas live in desktop-api/. */
import type { z } from 'zod'
import type { PivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import type { CsvChoice } from '@gladoffice/xlsx-gateway/glad/csv-import'
import type { NobodysChange } from '@gladoffice/platform/document-edits'
import type { AiPanelPrefs } from '@gladoffice/ui'
import type {
  workbookFileSchema,
  visualObjectSchema,
  cellStyleSchema,
} from './desktop-api/file-schema'
import type {
  workbookRangeResultSchema,
  workbookCellRecordSchema,
  WorkbookRangeRequest,
  WorkbookFormulaCellsRequest,
  WorkbookFormulaCellsResult,
  WorkbookRecalcRequest,
  WorkbookRecalcResult,
} from './desktop-api/range-schema'
import type {
  workbookCellEditSchema,
  workbookBulkConstantFillSchema,
  workbookStructuralOpSchema,
  workbookHyperlinkEditSchema,
  workbookCfStateSchema,
  workbookDvStateSchema,
  workbookNoteStateSchema,
  workbookSheetOpSchema,
  workbookFilterStateSchema,
  workbookSaveRequestSchema,
  workbookVisualAddSchema,
  workbookTableAddSchema,
  workbookPivotAddSchema,
} from './desktop-api/save-schema'

// limits shared with the xlsx gateway package; re-exported so consumers keep one import site
export { MAX_PATCH_ENTRY_BYTES } from '@gladoffice/xlsx-gateway/shared/edit-schemas'
export type {
  WorkbookChartEdit,
  WorkbookRichRun,
  WorkbookStyleEdit,
  WorkbookVisualEdit,
} from '@gladoffice/xlsx-gateway/shared/edit-schemas'

/// `file`: the written workbook as a session of its own, for a `reopen` request.
type WorkbookSaveResult = { file?: WorkbookFile | undefined }

interface WorkbookMediaRequest {
  sessionId: string
  visualId: string
}

/// Reads a user-named local image for AI-proposed insertion; the main
/// process verifies extension, magic bytes, and size before returning.
interface LocalImageRequest {
  path: string
}

interface LocalImageResult {
  mediaType: 'image/png' | 'image/jpeg' | 'image/gif'
  base64: string
}

/// Insert → Screenshot: grab the screen at full resolution.
interface ScreenCaptureRequest {
  id: string
}

export interface ScreenCaptureResult {
  mediaType: 'image/png'
  base64: string
  width: number
  height: number
}

interface WorkbookPivotRequest {
  sessionId: string
  /// Part paths straight from the sheet metadata's pivotTables entries.
  path: string
  cachePath: string
}

/// What the gateway's pivot parser reads from the file.
export type WorkbookPivotDefinition = PivotDefinition

interface WorkbookMediaResult {
  mediaType: string
  base64: string
}

export type WorkbookFile = z.infer<typeof workbookFileSchema>
export type WorkbookCellEdit = z.infer<typeof workbookCellEditSchema>
export type WorkbookBulkConstantFill = z.infer<typeof workbookBulkConstantFillSchema>
export type WorkbookStructuralOp = z.infer<typeof workbookStructuralOpSchema>
export type WorkbookHyperlinkEdit = z.infer<typeof workbookHyperlinkEditSchema>
export type WorkbookCfState = z.infer<typeof workbookCfStateSchema>
export type WorkbookDvState = z.infer<typeof workbookDvStateSchema>
export type WorkbookNoteState = z.infer<typeof workbookNoteStateSchema>
export type WorkbookSheetOp = z.infer<typeof workbookSheetOpSchema>
export type WorkbookFilterState = z.infer<typeof workbookFilterStateSchema>
/** What a save of an opened file will refuse. */
export interface SaveProblems {
  /** by sheet id: why it cannot be duplicated */
  readonly copies: ReadonlyMap<string, string>
  /** no value can be changed in it (glad/workbook-parts.ts in the gateway, packageRefusal) */
  readonly refused: boolean
}
export type WorkbookSaveRequest = z.infer<typeof workbookSaveRequestSchema>
export type WorkbookRangeResult = z.infer<typeof workbookRangeResultSchema>
export type WorkbookCellRecord = z.infer<typeof workbookCellRecordSchema>
/// The sheet's saved print settings as parsed from the file.
export type WorkbookPagePrintSettings = NonNullable<WorkbookRangeResult['pageSetup']>
export type WorkbookVisualObject = z.infer<typeof visualObjectSchema>
export type WorkbookVisualAdd = z.infer<typeof workbookVisualAddSchema>
export type WorkbookTableAdd = z.infer<typeof workbookTableAddSchema>
export type WorkbookPivotAdd = z.infer<typeof workbookPivotAddSchema>
export type WorkbookCellStyle = z.infer<typeof cellStyleSchema>

interface PdfPageVariant {
  headerTemplate?: string | undefined
  footerTemplate?: string | undefined
}

/// A rendered print job: the renderer lays the sheet out as HTML, the main
/// process turns it into a PDF via a hidden window.
export interface WorkbookExportPdfRequest extends Pick<
  WorkbookPagePrintSettings,
  'horizontalCentered' | 'verticalCentered' | 'overThenDown' | 'firstPageNumber'
> {
  fileName: string
  html: string
  landscape: boolean
  /// A named paper size or a custom size in inches.
  pageSize: 'A3' | 'A4' | 'A5' | 'Legal' | 'Letter' | 'Tabloid' | { width: number; height: number }
  /// Inches.
  margins: { top: number; bottom: number; left: number; right: number }
  scale: number
  /// Chromium print header/footer templates (rendered in the margin
  /// boxes; `pageNumber`/`totalPages` spans resolve per page). These are
  /// the odd-page (default) templates.
  headerTemplate?: string | undefined
  footerTemplate?: string | undefined
  /// Excel's differentFirst / differentOddEven variants. Presence means
  /// the variant is active (an empty object prints page 1 / even pages
  /// with no header or footer).
  firstPage?: PdfPageVariant | undefined
  evenPages?: PdfPageVariant | undefined
}

/// A PDF request; `formulasPending`: the recalculation had not finished in the export's wait;
/// `visualsMissing`: a chart, picture or shape was not ready and is left out.
export type PdfExportRequest = WorkbookExportPdfRequest & {
  formulasPending?: boolean
  visualsMissing?: boolean
}

/// `substitutedFonts`: the families written in a metric-compatible substitute, as
/// their bytes could not be embedded (docs/spec/fonts.md, Exports).
type WorkbookExportPdfResult =
  | { canceled: true }
  | { canceled: false; path: string; substitutedFonts?: string[]; pictureTexts?: string[] }

/// Print of the same laid-out HTML through the system print dialog. `ok: false`
/// without an error is the user closing the dialog.
type WorkbookPrintResult = { ok: true } | { ok: false; error?: string | undefined }

/// CSV export of the active sheet: the renderer serializes display values,
/// the main process runs the loss warning + save dialog and writes the bytes.
export interface WorkbookExportCsvRequest {
  fileName: string
  content: string
  /// Set when the workbook has more sheets than the exported one.
  activeSheetName?: string | undefined
}

type WorkbookExportCsvResult = { canceled: true } | { canceled: false; path: string }

type UiTheme = 'light' | 'dark' | 'system'

export interface DesktopApi {
  /** language switched from the shell home page */
  onLanguageChanged(
    handler: (
      lang: 'zh' | 'en' | 'ja' | 'ko' | 'fr' | 'de' | 'es' | 'th' | 'id' | 'ru' | 'ar',
    ) => void,
  ): () => void
  /** theme switched from the shell home page */
  onThemeChanged(handler: (theme: UiTheme) => void): () => void
  /** AI panel text size + chat-input spellcheck (Settings → General in the shell) */
  getAiPanelPrefs(): Promise<AiPanelPrefs>
  selectWorkbook(): Promise<WorkbookFile | null>
  /** multi-select xlsx picker; each file opens a secondary sidecar session for merge reads */
  selectWorkbooksForMerge(): Promise<WorkbookFile[] | null>
  /** Open dock run attachments (xlsx/xlsm/xls/csv/tsv bytes) as merge-source sessions. */
  openWorkbookFilesForMerge?(
    files: { name: string; bytes: Uint8Array }[],
  ): Promise<WorkbookFile[] | null>
  /// Re-open a known path through the normal open path (the pipeline
  /// selectWorkbook runs) to adopt a live session after a sidecar crash.
  /// Not the merge-source open: a recovered workbook is a normal session, and
  /// a csv/xls is imported as the workbook itself, not as a merge input.
  reopenWorkbook(path: string): Promise<WorkbookFile | null>
  /// The tab's CSV or TSV again, split and read as chosen (a key left out keeps the open's
  /// choice; undefined: Automatic); after an edit it asks first, and null is the answer No
  /// (spreadsheet.md, CSV delimiter and CSV decimal separator).
  reopenText?(choice: CsvChoice): Promise<WorkbookFile | null>
  /// The sidecar process died: every session id this renderer holds is gone.
  /// A positive crash signal — the main process raises it only for an actual
  /// process death, never for a session it closed or swapped on purpose.
  onSidecarCrashed(callback: () => void): () => void
  readWorkbookRange(request: WorkbookRangeRequest): Promise<WorkbookRangeResult>
  readWorkbookFormulas(request: WorkbookFormulaCellsRequest): Promise<WorkbookFormulaCellsResult>
  recalcWorkbook(request: WorkbookRecalcRequest): Promise<WorkbookRecalcResult>
  readWorkbookMedia(request: WorkbookMediaRequest): Promise<WorkbookMediaResult>
  readPivotDefinition(request: WorkbookPivotRequest): Promise<WorkbookPivotDefinition>
  /// The sheets a save cannot duplicate, by id, each with the reason the save would give.
  readSaveProblems?(sessionId: string): Promise<SaveProblems>
  readLocalImage(request: LocalImageRequest): Promise<LocalImageResult>
  /// null when the source vanished between listing and capture.
  captureScreenSource(request: ScreenCaptureRequest): Promise<ScreenCaptureResult | null>
  saveWorkbookEdits(request: WorkbookSaveRequest): Promise<WorkbookSaveResult>
  exportPdf(request: WorkbookExportPdfRequest): Promise<WorkbookExportPdfResult>
  printWorkbook(request: WorkbookExportPdfRequest): Promise<WorkbookPrintResult>
  exportCsv(request: WorkbookExportCsvRequest): Promise<WorkbookExportCsvResult>
  /// File › Export HTML: the page's text written as UTF-8 (docs/spec/conversions.md, 6).
  exportHtml(request: WorkbookExportCsvRequest): Promise<WorkbookExportCsvResult>
  closeWorkbook(sessionId: string): Promise<void>
  openExternal(url: string): Promise<void>
  /// A change to save, in words for the AI; `nobodys`: what follows by itself, no edit of anybody's.
  notifyPendingEdits(place: string, nobodys?: NobodysChange): void
  /// The shell asks for the workbook's bytes (a save, or with `background` its
  /// recovery copy); reply via reportCloseSaveResult.
  onCloseSaveRequest(callback: (request?: { background?: boolean }) => void): () => void
  /// `reason`: why the save failed, for the shell's notice (a refused recovery copy says why)
  reportCloseSaveResult(ok: boolean, reason?: string | null): void
  /// Is a shell-queued workbook path still waiting to be opened? (The shell's
  /// 'open' nudge loop can time out on slow cold starts; the renderer pulls.)
  hasQueuedWorkbook(): Promise<boolean>
}

export { workbookFileSchema } from './desktop-api/file-schema'
export { workbookRangeResultSchema } from './desktop-api/range-schema'
