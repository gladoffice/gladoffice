// SPDX-License-Identifier: Apache-2.0
// The workbook as one standalone HTML page (docs/spec/conversions.md, 6. Sheets: JSON and
// HTML): the editor's File › Export HTML fills it with print-layout tables, the CLI's
// `convert --to html` with the cells as displayed. No scripts, no outside addresses.
import { escapeMarkup } from '@gladoffice/platform/escape'

export interface WorkbookHtmlPage {
  readonly title: string
  readonly lang?: string
  readonly css: string
  readonly sections: readonly { readonly name: string; readonly body: string }[]
}

export function workbookHtmlPage({ title, lang, css, sections }: WorkbookHtmlPage): string {
  return (
    `<!doctype html><html${lang ? ` lang="${escapeMarkup(lang)}"` : ''}><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>${escapeMarkup(title)}</title><style>${css}\n` +
    `body { margin: 16px; }\nsection { overflow-x: auto; }\n` +
    `h2 { font-size: 14pt; font-weight: 600; margin: 24px 0 8px; }\n</style></head><body>` +
    sections
      .map(({ name, body }) => `<section><h2>${escapeMarkup(name)}</h2>${body}</section>`)
      .join('') +
    `</body></html>\n`
  )
}

/** The styles `valuesTable` needs: gridlines, a cell's line breaks kept, and each cell read from
 * its own first letter, whichever way its sheet runs. */
export const VALUES_TABLE_CSS =
  'table { border-collapse: collapse; }\n' +
  'td { border: 1px solid #d4d4d4; padding: 2px 6px; white-space: pre-wrap; vertical-align: bottom; unicode-bidi: plaintext; }'

/** A sheet's displayed text as a plain table, short rows padded to the widest. */
export function valuesTable(rows: readonly (readonly string[])[], rightToLeft = false): string {
  const width = rows.reduce((widest, row) => Math.max(widest, row.length), 0)
  const body = rows
    .map(
      (row) =>
        `<tr>${Array.from({ length: width }, (_, i) => `<td>${escapeMarkup(row[i] ?? '')}</td>`).join('')}</tr>`,
    )
    .join('')
  return `<table${rightToLeft ? ' dir="rtl"' : ''}>${body}</table>`
}
