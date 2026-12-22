// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// CSV export of the active sheet: display strings from the live Univer model
/// (number formats applied, formula results, values only), Excel-style
/// quoting, CRLF rows. The main process runs the loss warning + save dialog
/// and writes UTF-8 with a BOM so Excel reopens it correctly.

import type { ICellData } from '@univerjs/core'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { csvField, regionCsvDelimiter } from '@gladoffice/sheets-core/csv-field'
import { displayText, valueText } from '@gladoffice/sheets-core/display-text'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import type { CsvSourceField } from './csv-source'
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
  ): {
    getDisplayValues(): string[][]
    getCellDatas(): (ICellData | null | undefined | void)[][]
    getNumberFormats(): string[][]
  }
  getSheet(): {
    getCellMatrix(): {
      forValue(
        callback: (row: number, column: number, cell: { f?: string | null } | null) => unknown,
      ): void
    }
  }
}

/** The delimited formats Export writes: CSV (the Region's delimiter) and TSV (tabs). */
export type DelimitedFormat = 'csv' | 'tsv'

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

/// A cell's text by its number format, never cut to the column: General in full, no ####
/// and no `*x` fill. Only a number nobody changed takes the text of the opened file; a cell
/// without a plain value (rich text, a formula without a result) is what it shows.
function csvCellText(
  shown: string,
  cell: ICellData | null | undefined | void,
  format: () => string,
  date1904: boolean,
  source: (value: number, format: string) => string | undefined,
): string {
  const { v, t: type, p } = cell ?? {}
  if (p || v === undefined || v === null || v === '') return shown
  // the display values hold a ticked box as 1
  if (type === 3 || typeof v === 'boolean') return Number(v) || v === 'TRUE' ? 'TRUE' : 'FALSE'
  const hashed = /^#+$/.test(shown)
  if (!(type === 2 || (!type && typeof v === 'number')) || !Number.isFinite(Number(v)))
    return hashed ? String(v) : shown
  const value = Number(v)
  const pattern = format().replace(/^general$/i, '')
  const own = source(value, pattern)
  if (own !== undefined) return own
  if (!pattern) return valueText(value, undefined, date1904, regionFormats().decimal as '.' | ',')
  return hashed || pattern.includes('*') ? displayText(value, pattern, date1904) : shown
}

/// Serializes the active sheet's values (`csvCellText`); 'too-large' when the text
/// exceeds the IPC cap. Callers gate on preloadComplete first.
export function serializeActiveSheetCsv(
  sheet: CsvWorksheet,
  state: LazyWorkbookState | null,
  delimiter: string = regionCsvDelimiter(),
  source?: CsvSourceField,
): string | 'too-large' {
  const date1904 = state?.file?.date1904 === true
  const rowCount = Math.max(sheet.getLastRow(), 0) + 1
  const columnCount = Math.max(sheet.getLastColumn(), 0) + 1
  const parts: string[] = []
  let length = 0
  const tooLarge = withoutFormulaView(formulaViewSheets(state), sheet.getSheetId(), () => {
    for (let start = 0; start < rowCount; start += EXPORT_ROW_BLOCK) {
      const blockRows = Math.min(EXPORT_ROW_BLOCK, rowCount - start)
      const range = sheet.getRange(start, 0, blockRows, columnCount)
      const cells = range.getCellDatas()
      // slow to read, and most files have no styled number
      let formats: string[][] | undefined
      const rows = range.getDisplayValues().map((shown, row) =>
        shown.map((text, column) => {
          const cell = cells[row]?.[column]
          const format = () =>
            cell?.s ? ((formats ??= range.getNumberFormats())[row]?.[column] ?? '') : ''
          return csvCellText(text, cell, format, date1904, (value, pattern) =>
            source?.(start + row, column, value, pattern),
          )
        }),
      )
      const part = csvFromDisplayRows(rows, delimiter)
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
/// sheet. `source`: the opened file's own text (csv-source.ts).
export function activeSheetCsvRequest(
  ctx: Pick<CsvExportContext, 'univerRef' | 'lazyWorkbookRef'>,
  format: DelimitedFormat = 'csv',
  source?: CsvSourceField,
): WorkbookExportCsvRequest | string | null {
  const runtime = ctx.univerRef.current
  const active = activeCsvSheet(runtime)
  if (!runtime || !active) return null
  const { sheet, sheetCount } = active
  const state = ctx.lazyWorkbookRef.current
  if (state && !state.flags.preloadComplete) return t(MESSAGES[format].needsFullLoad)
  const content = serializeActiveSheetCsv(
    sheet,
    state,
    format === 'tsv' ? '\t' : regionCsvDelimiter(),
    source,
  )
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
