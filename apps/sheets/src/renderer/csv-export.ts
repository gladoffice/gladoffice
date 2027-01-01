// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// CSV export of the active sheet: display strings from the live Univer model
/// (number formats applied, formula results, values only), Excel-style
/// quoting, CRLF rows. The main process runs the loss warning + save dialog
/// and writes UTF-8 with a BOM so Excel reopens it correctly.

import {
  CommandType,
  ICommandService,
  type ICellData,
  type IRange,
  type IStyleData,
} from '@univerjs/core'
import { atOnce, inSlices } from '@gladoffice/platform/slices'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { csvField, regionCsvDelimiter } from '@gladoffice/sheets-core/csv-field'
import { displayText, valueText } from '@gladoffice/sheets-core/display-text'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import { awaitsResults } from './calc-options'
import type { settleEdits } from './calc-settle'
import type { CsvForm } from './csv-source'
import { MAX_CSV_EXPORT_CHARS } from '../shared/ipc-channels'
import type { WorkbookExportCsvRequest } from '../shared/desktop-api'
import { formulaViewSheets } from './formula-view'
import { t } from './i18n/locale'
import { showToast } from '@gladoffice/ui/toast-bus'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { cellText } from './univer-sync/cell-text'

/// Rows read between two pauses: a few ms of work.
export const EXPORT_ROW_BLOCK = 16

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
  }
  getWorkbook(): {
    getStyles(): { getStyleByCell(cell: ICellData): IStyleData | null | undefined | void }
  }
  getSheet(): {
    getMergeData(): IRange[]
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

/// A cell's text by its number format (`pattern`, '' for General), never cut to the column:
/// General in full, no #### and no `*x` fill.
function csvCellText(
  cell: ICellData,
  pattern: string,
  shown: () => string,
  date1904: boolean,
  decimal = regionFormats().decimal,
): string {
  const { v, t: type } = cell
  if (cell.p || v === undefined || v === null || v === '') return cellText(cell, shown)
  // the display values hold a ticked box as 1
  if (type === 3 || typeof v === 'boolean') return Number(v) || v === 'TRUE' ? 'TRUE' : 'FALSE'
  const value = Number(v)
  if (!(type === 2 || (!type && typeof v === 'number')) || !Number.isFinite(value))
    return cellText(cell, shown)
  // a format draws the Region's separators, which a file with the other decimal would misread
  if (!pattern || decimal !== regionFormats().decimal)
    return valueText(value, pattern || undefined, date1904, decimal as '.' | ',')
  const text = pattern.includes('*') ? '#' : shown()
  return /^#+$/.test(text) ? displayText(value, pattern, date1904) : text
}

/// Which cells of a row a merge covers. A full load reads the file's values under a merge that was
/// made before it, and a CSV has no merges to say that they are gone.
export function coveredIn(merges: readonly IRange[], row: number): (column: number) => boolean {
  const here = merges.filter(({ startRow, endRow }) => startRow <= row && row <= endRow)
  return (column) =>
    here.some(
      ({ startRow, startColumn, endColumn }) =>
        startColumn <= column && column <= endColumn && (row > startRow || column > startColumn),
    )
}

/// The field of a cell in the text: as its file has it while nobody changed it (`form`).
export function cellField(
  cell: ICellData | null | undefined | void,
  [row, column]: readonly [number, number],
  styles: ReturnType<ReturnType<CsvWorksheet['getWorkbook']>['getStyles']>,
  shown: () => string,
  date1904: boolean,
  form?: CsvForm,
): string {
  if (!cell) return form ? form.field(row, column, '') : ''
  const own = styles.getStyleByCell(cell)?.n?.pattern ?? ''
  const pattern = /^general$/i.test(own) ? '' : own
  const untouched = form?.untouched(row, column, cell, pattern)
  if (untouched !== undefined) return untouched
  const text = csvCellText(cell, pattern, shown, date1904, form?.decimal)
  return form ? form.field(row, column, text, cell.v, pattern) : text
}

/// Runs `read` in slices, so a long sheet leaves the page free, once the edits before it have
/// their results. A change to the workbook meanwhile starts it again, then in one go and again
/// with the results: the text never holds half an edit. Fails with `late` without them. `settling`:
/// a save's, which loads nothing from a module of the opening (shell.md, Idle preload).
export async function readInSlices<T>(
  runtime: UniverRuntime,
  state: LazyWorkbookState | null,
  late: string,
  read: () => Generator<void, T>,
  settling?: typeof settleEdits,
): Promise<T> {
  async function settle(): Promise<void> {
    if (!awaitsResults(runtime, state)) return
    // only a fresh edit needs it: not in the first open (quality.md, Budgets)
    const settled = settling ?? (await import('./calc-settle')).settleEdits
    if (!(await settled(runtime, state))) throw new Error(late)
  }
  await settle()
  let changed = false
  const commands = runtime.univer.__getInjector().get(ICommandService)
  const watch = commands.onCommandExecuted(({ type }) => {
    changed ||= type === CommandType.MUTATION
  })
  function* steps(): Generator<void, { whole: T } | undefined> {
    const reading = read()
    for (let step = reading.next(); ; step = reading.next()) {
      if (step.done) return { whole: step.value }
      yield
      if (changed) return undefined
    }
  }
  try {
    const sliced = await inSlices(steps())
    if (sliced) return sliced.whole
    await settle()
    return atOnce(read())
  } finally {
    watch.dispose()
  }
}

/// Serializes the active sheet's values (`csvCellText`); 'too-large' when the text
/// exceeds the IPC cap. Callers gate on preloadComplete first.
export const serializeActiveSheetCsv = (...from: Parameters<typeof csvSteps>) =>
  atOnce(csvSteps(...from))

function* csvSteps(
  sheet: CsvWorksheet,
  state: LazyWorkbookState | null,
  delimiter: string = regionCsvDelimiter(),
  form?: CsvForm,
): Generator<void, string | 'too-large'> {
  const date1904 = state?.file?.date1904 === true
  const rowCount = Math.max(sheet.getLastRow(), 0) + 1
  const columnCount = Math.max(sheet.getLastColumn(), 0) + 1
  const parts: string[] = []
  // a lookup by style id; the range's getNumberFormats composes a style for every cell
  const styles = sheet.getWorkbook().getStyles()
  let length = 0
  for (let start = 0; start < rowCount; start += EXPORT_ROW_BLOCK) {
    const blockRows = Math.min(EXPORT_ROW_BLOCK, rowCount - start)
    const part = withoutFormulaView(formulaViewSheets(state), sheet.getSheetId(), () => {
      const block = sheet.getRange(start, 0, blockRows, columnCount).getCellDatas()
      const rows = block.map((cells, offset) => {
        const row = start + offset
        // slow to read, and an untouched row needs none
        let display: string[] | undefined
        const isCovered = coveredIn(form ? sheet.getSheet().getMergeData() : [], row)
        return cells.map((inGrid, column) => {
          const cell = isCovered(column) ? null : inGrid
          const shown = () =>
            (display ??= sheet.getRange(row, 0, 1, columnCount).getDisplayValues()[0]!)[column]!
          return cellField(cell, [row, column], styles, shown, date1904, form)
        })
      })
      if (!form) return csvFromDisplayRows(rows, delimiter)
      return rows.map((fields, offset) => form.line(start + offset, fields)).join('')
    })
    length += part.length
    if (length > MAX_CSV_EXPORT_CHARS) return 'too-large'
    parts.push(part)
    yield
  }
  const text = parts.join('')
  return form ? form.whole(text, rowCount) : text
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
/// sheet. `form`: a save's, as the opened file has it (csv-source.ts).
export async function activeSheetCsvRequest(
  ctx: Pick<CsvExportContext, 'univerRef' | 'lazyWorkbookRef'>,
  format: DelimitedFormat = 'csv',
  form?: CsvForm,
  settling?: typeof settleEdits,
): Promise<WorkbookExportCsvRequest | string | null> {
  const runtime = ctx.univerRef.current
  const active = activeCsvSheet(runtime)
  if (!runtime || !active) return null
  const { sheet, sheetCount } = active
  const state = ctx.lazyWorkbookRef.current
  if (state && !state.flags.preloadComplete) return t(MESSAGES[format].needsFullLoad)
  const delimiter = format === 'tsv' ? '\t' : regionCsvDelimiter()
  const read = () => csvSteps(sheet, state, delimiter, form)
  const late = t(MESSAGES[format].failed)
  const content = await readInSlices(runtime, state, late, read, settling)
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
    const request = await activeSheetCsvRequest(ctx, format)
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
