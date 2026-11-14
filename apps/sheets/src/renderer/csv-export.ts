// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// CSV export of the active sheet: display strings from the live Univer model
/// (number formats applied, formula results, values only), Excel-style
/// quoting, CRLF rows. The main process runs the loss warning + save dialog
/// and writes UTF-8 with a BOM so Excel reopens it correctly.

import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { MAX_CSV_EXPORT_CHARS } from '../shared/ipc-channels'
import type { WorkbookExportCsvRequest } from '../shared/desktop-api'
import { formulaViewSheets } from './formula-view'
import { t } from './i18n/locale'
import { showToast } from '@gladoffice/ui/toast-bus'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/// Rows fetched per getDisplayValues call, bounding the facade's allocation.
const EXPORT_ROW_BLOCK = 4096

/** The App refs/state the CSV export needs; built fresh per call. */
export interface CsvExportContext {
  univerRef: { readonly current: UniverRuntime | null }
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  setMessage: (message: string) => void
}

/// The slice of the Univer facade the export reads (structural, so the
/// caller passes the FWorksheet through a cast — same pattern as print-html).
interface CsvWorksheet {
  getLastRow(): number
  getLastColumn(): number
  getSheetId(): string
  getSheetName(): string
  getRange(
    row: number,
    column: number,
    numRows: number,
    numColumns: number,
  ): { getDisplayValues(): string[][] }
  getSheet(): {
    getCellMatrix(): {
      forValue(
        callback: (row: number, column: number, cell: { f?: string | null } | null) => unknown,
      ): void
    }
  }
}

/** The delimited formats Export writes: CSV (commas) and TSV (tabs). */
export type DelimitedFormat = 'csv' | 'tsv'
const DELIMITERS: Record<DelimitedFormat, string> = { csv: ',', tsv: '\t' }

/// A field quoted as Excel quotes it when it carries the delimiter, a quote or a newline.
/// A rich-text cell's display text is its document's dataStream, closed by CR LF: that
/// end is not part of the cell's text.
export function csvField(text: string, delimiter = ','): string {
  const normalized = text.replace(/\r\n$/, '').replace(/\r\n|\r/g, '\n')
  return normalized.includes(delimiter) || /["\n]/.test(normalized)
    ? `"${normalized.replace(/"/g, '""')}"`
    : normalized
}

export function csvFromDisplayRows(rows: readonly (readonly string[])[], delimiter = ','): string {
  return rows
    .map((row) => row.map((text) => csvField(text, delimiter)).join(delimiter) + '\r\n')
    .join('')
}

/// Runs `read` with the sheet dropped from the formula-view set, restoring it
/// afterwards: CSV always exports calculated values, and in formula view the
/// display interceptor would hand getDisplayValues the formula text instead.
/// The read is synchronous, so the grid never repaints while the flag is off.
export function withoutFormulaView<T>(sheets: Set<string>, sheetId: string, read: () => T): T {
  const hadFormulaView = sheets.delete(sheetId)
  try {
    return read()
  } finally {
    if (hadFormulaView) sheets.add(sheetId)
  }
}

/// Serializes the active sheet's display grid; 'too-large' when the text
/// exceeds the IPC cap. Callers gate on preloadComplete first.
export function serializeActiveSheetCsv(
  sheet: CsvWorksheet,
  state: LazyWorkbookState | null,
  delimiter = ',',
): string | 'too-large' {
  const rowCount = Math.max(sheet.getLastRow(), 0) + 1
  const columnCount = Math.max(sheet.getLastColumn(), 0) + 1
  const parts: string[] = []
  let length = 0
  const tooLarge = withoutFormulaView(formulaViewSheets(state), sheet.getSheetId(), () => {
    for (let start = 0; start < rowCount; start += EXPORT_ROW_BLOCK) {
      const blockRows = Math.min(EXPORT_ROW_BLOCK, rowCount - start)
      const part = csvFromDisplayRows(
        sheet.getRange(start, 0, blockRows, columnCount).getDisplayValues(),
        delimiter,
      )
      length += part.length
      if (length > MAX_CSV_EXPORT_CHARS) return true
      parts.push(part)
    }
    return false
  })
  return tooLarge ? 'too-large' : parts.join('')
}

/// The active FWorksheet through the structural CsvWorksheet slice, plus the
/// live sheet count — shared by the menu export and the save flows.
function activeCsvSheet(
  runtime: UniverRuntime | null,
): { sheet: CsvWorksheet; sheetCount: number } | null {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  if (!workbook || !worksheet) return null
  return {
    sheet: worksheet as unknown as CsvWorksheet,
    sheetCount: workbook.getSheets().length,
  }
}

/// A worksheet by id through the CsvWorksheet slice (the active sheet when
/// omitted) — the AI create_document path's analog of activeCsvSheet.
export function csvSheetById(runtime: UniverRuntime | null, sheetId?: string): CsvWorksheet | null {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  const worksheet =
    sheetId === undefined ? workbook?.getActiveSheet() : workbook?.getSheetBySheetId(sheetId)
  return worksheet ? (worksheet as unknown as CsvWorksheet) : null
}

/// What each format's export says, in the UI language (TSV: editors.md, Export TSV).
const MESSAGES = {
  csv: {
    exporting: 'appCsvExporting',
    needsFullLoad: 'appCsvExportNeedsFullLoad',
    tooLarge: 'appCsvExportTooLarge',
    canceled: 'appCsvExportCanceled',
    activeOnly: 'appCsvExportedActiveOnly',
    failed: 'appCsvExportFailed',
  },
  tsv: {
    exporting: 'appTsvExporting',
    needsFullLoad: 'appTsvExportNeedsFullLoad',
    tooLarge: 'appTsvExportTooLarge',
    canceled: 'appTsvExportCanceled',
    activeOnly: 'appTsvExportedActiveOnly',
    failed: 'appTsvExportFailed',
  },
} as const

/// Export CSV's (or Export TSV's) request for the active sheet (the File menu's and the
/// workspace control's export), the reason it cannot be made, or null without an active
/// sheet.
export function activeSheetCsvRequest(
  ctx: Pick<CsvExportContext, 'univerRef' | 'lazyWorkbookRef'>,
  format: DelimitedFormat = 'csv',
): WorkbookExportCsvRequest | string | null {
  const runtime = ctx.univerRef.current
  const active = activeCsvSheet(runtime)
  if (!runtime || !active) return null
  const { sheet, sheetCount } = active
  const state = ctx.lazyWorkbookRef.current
  if (state && !state.flags.preloadComplete) return t(MESSAGES[format].needsFullLoad)
  const content = serializeActiveSheetCsv(sheet, state, DELIMITERS[format])
  if (content === 'too-large') return t(MESSAGES[format].tooLarge)
  const baseName = (state?.file.name ?? 'Book1').replace(/\.[^.]+$/, '')
  return {
    fileName: `${baseName}.${format}`,
    content,
    ...(sheetCount > 1 ? { activeSheetName: sheet.getSheetName() } : {}),
  }
}

/// Save As CSV, TSV or JSON: the status shows and paints before `work` reads the sheet
/// (editors.md, Sheets output), and clears once the text is made; the shell then writes it.
export async function withSaveStatus<T>(
  ctx: Pick<CsvExportContext, 'setMessage'>,
  format: DelimitedFormat | 'json',
  work: () => T | Promise<T>,
): Promise<T> {
  ctx.setMessage(t('appSavingAs', { format: format.toUpperCase() }))
  await nextPaint()
  try {
    return await work()
  } finally {
    ctx.setMessage('')
  }
}

export async function handleExportCsv(
  ctx: CsvExportContext,
  format: DelimitedFormat = 'csv',
): Promise<void> {
  const messages = MESSAGES[format]
  try {
    // the status shows before the sheet is read (shell.md, Long actions give immediate,
    // visible progress); every outcome below replaces it
    ctx.setMessage(t(messages.exporting))
    await nextPaint()
    const request = activeSheetCsvRequest(ctx, format)
    if (request === null) {
      ctx.setMessage('')
      return
    }
    if (typeof request === 'string') {
      ctx.setMessage(request)
      return
    }
    const result = await window.desktopApi.exportCsv(request)
    if (result.canceled) {
      ctx.setMessage(t(messages.canceled))
      return
    }
    // Toast like the regular save paths: the status bar alone is easy to
    // miss, and a CSV Save As keeps the window on the source workbook — with
    // no prominent confirmation the export reads as "nothing was saved".
    const exported =
      request.activeSheetName !== undefined
        ? t(messages.activeOnly, { name: request.activeSheetName, path: result.path })
        : t('appCsvExported', { path: result.path })
    ctx.setMessage(exported)
    showToast(exported)
  } catch (error: unknown) {
    const failed = error instanceof Error ? error.message : t(messages.failed)
    ctx.setMessage(failed)
    showToast(failed, 'error', error)
  }
}
