// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// A table whose first row names its columns, as Bulk create and mail merge fill from it.

/** Parse CSV / TSV (RFC 4180 quoting; delimiter auto-detected). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const firstLine = src.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = [',', ';', '\t'].reduce((best, d) =>
    firstLine.split(d).length > firstLine.split(best).length ? d : best,
  )
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += ch
    } else if (ch === '"' && cell === '') {
      quoted = true
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  // drop fully empty lines, trim cells
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''))
}

/**
 * The rows of tab-separated text as Excel, Google Sheets and Calc copy it, each cell as it is.
 * A cell in double quotes may hold tabs, line breaks and doubled quotes; it ends at a quote
 * right before a tab, a line break or the end, else its quotes are text.
 */
export function copiedRows(text: string): string[][] {
  const src = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  const rows: string[][] = [[]]
  const cell = /"((?:[^"]|"")*)"(?=[\t\n]|$)|[^\t\n]*/y
  for (;;) {
    const [plain, quoted] = cell.exec(src)!
    rows.at(-1)!.push(quoted?.replaceAll('""', '"') ?? plain)
    if (cell.lastIndex >= src.length) return rows
    if (src[cell.lastIndex++] === '\n') rows.push([])
  }
}

/** Rows as the text a spreadsheet copies, which `parseCsv` reads back. */
export const rowsAsText = (rows: readonly (readonly string[])[]): string =>
  Array.from(rows, (row) =>
    Array.from(row, (cell = '') =>
      /[\t\r\n",;]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell,
    ).join('\t'),
  ).join('\n')

/** Header row + data rows → records keyed by header. */
export function toRecords(rows: string[][]): {
  headers: string[]
  records: Record<string, string>[]
} {
  const [headers = [], ...data] = rows
  return {
    headers,
    records: data.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? '']))),
  }
}
