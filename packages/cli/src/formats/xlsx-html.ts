// SPDX-License-Identifier: Apache-2.0
// The workbook as an HTML page (docs/spec/conversions.md, 6. Sheets: JSON and HTML): the
// visible sheets' cells as the CSV export writes them, hidden rows and columns left out, in
// the page the editor's Export HTML writes. Node has no grid layout, so the tables carry no merges or cell formats.
import { parseCsv } from '@gladoffice/xlsx-gateway/glad/csv-import'
import {
  VALUES_TABLE_CSS,
  valuesTable,
  workbookHtmlPage,
} from '@gladoffice/sheets-core/workbook-html'
import { CliError, EXIT, type Warning } from '../result'
import { textLanguage } from './markdown'
import { sheetToCsv, withOpenWorkbook } from './xlsx'

/** The app's ceiling for one export (MAX_CSV_EXPORT_CHARS), here over the whole page. */
const MAX_HTML_CHARS = 64_000_000

export async function workbookToHtml(
  path: string,
  title: string,
): Promise<{ html: string; sheets: number; warnings: Warning[] }> {
  const sheets = await withOpenWorkbook(path, async (_client, wb) =>
    wb.sheets.filter((sheet) => !sheet.hidden && !sheet.chartSheet),
  )
  const sections: { name: string; body: string }[] = []
  const words: string[] = []
  const warnings = new Map<string, Warning>()
  let chars = 0
  for (const { name, rightToLeft } of sheets) {
    const { text, warnings: sheetWarnings } = await sheetToCsv(path, {
      sheet: name,
      formatted: true,
      visibleOnly: true,
    })
    for (const warning of sheetWarnings ?? []) warnings.set(warning.code, warning)
    // the leading empty line keeps a first cell that reads "sep=;" from being taken for
    // Excel's delimiter declaration, which parseCsv strips
    const body = valuesTable(parseCsv('\n' + text, ',').slice(1), rightToLeft)
    chars += body.length
    if (chars > MAX_HTML_CHARS)
      throw new CliError(EXIT.conversion, 'workbook is too large to export as HTML', {
        limit_chars: MAX_HTML_CHARS,
      })
    sections.push({ name, body })
    words.push(text)
  }
  const lang = textLanguage(words.join('\n'))
  const html = workbookHtmlPage({ title, lang, css: VALUES_TABLE_CSS, sections })
  return { html, sheets: sections.length, warnings: [...warnings.values()] }
}
