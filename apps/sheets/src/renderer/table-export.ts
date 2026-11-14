// SPDX-License-Identifier: Apache-2.0
// Save As JSON and File › Export HTML (docs/spec/conversions.md, 6. Sheets: JSON and
// HTML): the active sheet as an array of records, and the visible sheets as one
// standalone page of tables laid out by the print layout. Loaded on the save or export
// that needs it, never with the editor's first open.
import { htmlLang } from '@gladoffice/i18n'
import type { EffectivePageSetup } from './print-settings'
import { buildSheetPrintPayload, type PrintWorksheet } from './print-html'
import { withoutFormulaView, type CsvExportContext } from './csv-export'
import { formulaViewSheets } from './formula-view'
import { getLang, t } from './i18n/locale'
import { showToast } from '@gladoffice/ui/toast-bus'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { cellModelValues, sheetRecordsJson } from '../shared/json-table'
import { MAX_CSV_EXPORT_CHARS } from '../shared/ipc-channels'
import type { WorkbookExportCsvRequest } from '../shared/desktop-api'

type ExportContext = Pick<CsvExportContext, 'univerRef' | 'lazyWorkbookRef'>

/** The print layout's limit: a larger sheet is refused before it is laid out. */
const MAX_HTML_CELLS = 50_000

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

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!,
  )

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
    const { html } = buildSheetPrintPayload(worksheet, HTML_SETUP, `${title}.html`, name)
    css ||= /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? ''
    const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? ''
    return `<section><h2>${escapeHtml(name)}</h2>${body}</section>`
  })
  return (
    `<!doctype html><html lang="${htmlLang(getLang())}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>${escapeHtml(title)}</title><style>${css}\n` +
    `body { margin: 16px; }\nsection { overflow-x: auto; }\n` +
    `h2 { font-size: 14pt; font-weight: 600; margin: 24px 0 8px; }\n</style></head><body>` +
    sections.join('') +
    `</body></html>\n`
  )
}

/** The workbook's name without its extension. */
const baseName = (ctx: ExportContext) =>
  (ctx.lazyWorkbookRef.current?.file.name ?? 'Book1').replace(/\.[^.]+$/, '')

/** Save As JSON's request for the active sheet, the reason it cannot be made, or null. */
export function activeSheetJsonRequest(
  ctx: ExportContext,
): WorkbookExportCsvRequest | string | null {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const sheet = workbook?.getActiveSheet()
  if (!workbook || !sheet) return null
  const state = ctx.lazyWorkbookRef.current
  if (state && !state.flags.preloadComplete) return t('appJsonExportNeedsFullLoad')
  const rows = Math.max(sheet.getLastRow(), 0) + 1
  const columns = Math.max(sheet.getLastColumn(), 0) + 1
  const range = sheet.getRange(0, 0, rows, columns)
  // calculated values, as CSV: formula view shows the formula text instead; the types
  // come from the cell model, where a formatted number is still a number
  const [display, values] = withoutFormulaView(formulaViewSheets(state), sheet.getSheetId(), () => [
    range.getDisplayValues(),
    cellModelValues(range.getCellDatas()),
  ])
  const content = sheetRecordsJson(display, values)
  if (content.length > MAX_CSV_EXPORT_CHARS) return t('appJsonExportTooLarge')
  return {
    fileName: `${baseName(ctx)}.json`,
    content,
    ...(workbook.getSheets().length > 1 ? { activeSheetName: sheet.getSheetName() } : {}),
  }
}

/** Export HTML's request for the visible sheets, the reason it cannot be made, or null. */
export function workbookHtmlRequest(ctx: ExportContext): WorkbookExportCsvRequest | string | null {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  if (!workbook) return null
  const state = ctx.lazyWorkbookRef.current
  if (state && !state.flags.preloadComplete) return t('appHtmlExportNeedsFullLoad')
  // a chart sheet has no cells to show
  const chartSheets = new Set(state?.file.sheets.filter((s) => s.chartSheet).map((s) => s.id))
  const sheets = workbook
    .getSheets()
    .filter((sheet) => !sheet.isSheetHidden() && !chartSheets.has(sheet.getSheetId()))
  if (
    sheets.some(
      (sheet) =>
        (Math.max(sheet.getLastRow(), 0) + 1) * (Math.max(sheet.getLastColumn(), 0) + 1) >
        MAX_HTML_CELLS,
    )
  )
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
    const request = workbookHtmlRequest(ctx)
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
