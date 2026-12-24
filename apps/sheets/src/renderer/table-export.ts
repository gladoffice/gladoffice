// SPDX-License-Identifier: Apache-2.0
// Save As JSON and File › Export HTML (docs/spec/conversions.md, 6. Sheets: JSON and
// HTML): the active sheet as an array of records, and the visible sheets as one
// standalone page of tables laid out by the print layout. Loaded on the save or export
// that needs it, never with the editor's first open.
import { htmlLang } from '@gladoffice/i18n'
import type { EffectivePageSetup } from './print-settings'
import { buildSheetPrintPayload, MAX_PRINT_CELLS, type PrintWorksheet } from './print-html'
import { printedCells, shownLines, usedArea } from './print-lines'
import {
  EXPORT_ROW_BLOCK,
  readInSlices,
  withoutFormulaView,
  type CsvExportContext,
} from './csv-export'
import { settleEdits } from './calc-settle'
import { formulaViewSheets } from './formula-view'
import { cellText } from './univer-sync/cell-text'
import { getLang, t } from './i18n/locale'
import { showToast } from '@gladoffice/ui/toast-bus'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import {
  cellModelValues,
  jsonTableRows,
  sheetRecordsJson,
} from '@gladoffice/sheets-core/json-table'
import { MAX_CSV_EXPORT_CHARS } from '../shared/ipc-channels'
import type { WorkbookExportCsvRequest } from '../shared/desktop-api'
import { workbookHtmlPage } from '@gladoffice/sheets-core/workbook-html'

type ExportContext = Pick<CsvExportContext, 'univerRef' | 'lazyWorkbookRef'>

/** The page setup an HTML table is laid out with: the used range, with gridlines. */
const HTML_SETUP: EffectivePageSetup = {
  orientation: 'portrait',
  paperSize: 9,
  scale: 100,
  fitToWidth: 0,
  fitToHeight: 0,
  fitToPage: false,
  margins: { left: 0, right: 0, top: 0, bottom: 0, header: 0, footer: 0 },
  printGridlines: true,
  printHeadings: false,
  printAreas: [],
  printTitles: null,
  header: null,
  footer: null,
  firstPage: null,
  evenPages: null,
  headerFooterScaleWithDoc: false,
  headerFooterPictures: [],
}

/**
 * The sheets as one standalone page: a heading and a table per sheet, laid out by the
 * print layout (values as displayed, merged cells, cell formats). No scripts, no
 * pictures and no outside addresses: the page's own styles only.
 */
export function workbookHtml(
  title: string,
  sheets: readonly { name: string; worksheet: PrintWorksheet }[],
): string {
  let css = ''
  const sections = sheets.map(({ name, worksheet }) => {
    const { html } = buildSheetPrintPayload(
      worksheet,
      HTML_SETUP,
      `${title}.html`,
      name,
      undefined,
      undefined,
      // a sheet whose rows are all hidden keeps its heading
      { emptyAllowed: true },
    )
    css ||= /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? ''
    return { name, body: /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '' }
  })
  return workbookHtmlPage({ title, lang: htmlLang(getLang()), css, sections })
}

/** The workbook's name without its extension. */
const baseName = (ctx: ExportContext) =>
  (ctx.lazyWorkbookRef.current?.file.name ?? 'Book1').replace(/\.[^.]+$/, '')

/**
 * Save As JSON's request for the active sheet, the reason it cannot be made, or null.
 * `source`: the JSON the tab opened from, whose values the cells nobody edited keep.
 */
export async function activeSheetJsonRequest(
  ctx: ExportContext,
  source?: string,
): Promise<WorkbookExportCsvRequest | string | null> {
  const runtime = ctx.univerRef.current
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  const sheet = workbook?.getActiveSheet()
  if (!runtime || !workbook || !sheet) return null
  const state = ctx.lazyWorkbookRef.current
  if (state && !state.flags.preloadComplete) return t('appJsonExportNeedsFullLoad')
  const late = t('appSaveFailed')
  const { display, values, formats } = await readInSlices(runtime, state, late, function* () {
    const rows = Math.max(sheet.getLastRow(), 0) + 1
    const columns = Math.max(sheet.getLastColumn(), 0) + 1
    const read = { display: [] as string[][], values: [] as unknown[][], formats: [] as string[][] }
    for (let start = 0; start < rows; start += EXPORT_ROW_BLOCK) {
      const range = sheet.getRange(start, 0, Math.min(EXPORT_ROW_BLOCK, rows - start), columns)
      // calculated values, as CSV: formula view shows the formula text instead; the types
      // come from the cell model, where a formatted number is still a number
      const cells = range.getCellDatas()
      const shown = withoutFormulaView(formulaViewSheets(state), sheet.getSheetId(), () =>
        range.getDisplayValues(),
      )
      read.display.push(
        ...shown.map((line, row) => line.map((text, at) => cellText(cells[row]?.[at], () => text))),
      )
      read.values.push(...cellModelValues(cells))
      read.formats.push(...range.getNumberFormats())
      yield
    }
    return read
  })
  const content = sheetRecordsJson(display, values, {
    formats,
    date1904: state?.file.date1904 === true,
    ...(source === undefined ? {} : { source: jsonTableRows(source) ?? undefined }),
  })
  if (content.length > MAX_CSV_EXPORT_CHARS) return t('appJsonExportTooLarge')
  return {
    fileName: `${baseName(ctx)}.json`,
    content,
    ...(workbook.getSheets().length > 1 ? { activeSheetName: sheet.getSheetName() } : {}),
  }
}

/** Export HTML's request for the visible sheets, the reason it cannot be made, or null. */
export async function workbookHtmlRequest(
  ctx: ExportContext,
): Promise<WorkbookExportCsvRequest | string | null> {
  const runtime = ctx.univerRef.current
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!runtime || !workbook) return null
  const state = ctx.lazyWorkbookRef.current
  if (state && !state.flags.preloadComplete) return t('appHtmlExportNeedsFullLoad')
  if (!(await settleEdits(runtime, state))) return t('appHtmlExportFailed')
  // a chart sheet has no cells to show
  const chartSheets = new Set(state?.file.sheets.filter((s) => s.chartSheet).map((s) => s.id))
  const sheets = workbook
    .getSheets()
    .filter((sheet) => !sheet.isSheetHidden() && !chartSheets.has(sheet.getSheetId()))
  // refused before anything is laid out, with a message that names no print area
  const tooLarge = (sheet: PrintWorksheet) => {
    const lines = shownLines(sheet)
    return printedCells(usedArea(sheet, [], lines), lines) > MAX_PRINT_CELLS
  }
  if (sheets.some((sheet) => tooLarge(sheet as unknown as PrintWorksheet)))
    return t('appHtmlExportTooLarge')
  const formulaView = formulaViewSheets(state)
  const title = baseName(ctx)
  // values as displayed: every sheet out of formula view while the page is built
  const hidden = sheets.map((sheet) => sheet.getSheetId()).filter((id) => formulaView.delete(id))
  try {
    const content = workbookHtml(
      title,
      sheets.map((sheet) => ({
        name: sheet.getSheetName(),
        worksheet: sheet as unknown as PrintWorksheet,
      })),
    )
    return { fileName: `${title}.html`, content }
  } finally {
    for (const id of hidden) formulaView.add(id)
  }
}

/** File › Export HTML: the page written through the shell, the outcome in the status line. */
export async function handleExportHtml(ctx: CsvExportContext): Promise<void> {
  try {
    // the status shows before the page is laid out; every outcome below replaces it
    ctx.setMessage(t('appHtmlExporting'))
    await nextPaint()
    const request = await workbookHtmlRequest(ctx)
    if (request === null) {
      ctx.setMessage('')
      return
    }
    if (typeof request === 'string') {
      ctx.setMessage(request)
      return
    }
    const result = await window.desktopApi.exportHtml(request)
    if (result.canceled) {
      ctx.setMessage(t('appHtmlExportCanceled'))
      return
    }
    const exported = t('appCsvExported', { path: result.path })
    ctx.setMessage(exported)
    showToast(exported)
  } catch (error: unknown) {
    const failed = error instanceof Error ? error.message : t('appHtmlExportFailed')
    ctx.setMessage(failed)
    showToast(failed, 'error', error)
  }
}
