// SPDX-License-Identifier: Apache-2.0
// File › Export HTML (docs/spec/conversions.md, 6. Sheets: JSON and HTML): the visible
// sheets as one standalone page, a table per sheet laid out by the print layout.
import { beforeEach, describe, expect, it } from 'vitest'
import { setModuleLang } from '../src/renderer/i18n/locale'
import type { PrintWorksheet } from '../src/renderer/print-html'
import { workbookHtml, workbookHtmlRequest } from '../src/renderer/table-export'

interface FakeCell {
  text: string
  value?: unknown
  style?: Record<string, unknown> | null
}

/** A worksheet of `cells` with optional merges, through the facade slice the layout reads. */
function sheet(
  name: string,
  cells: FakeCell[][],
  merges: { row: number; column: number; rows: number; columns: number }[] = [],
  hidden = false,
) {
  const at = (row: number, column: number) => cells[row]?.[column]
  const worksheet: PrintWorksheet = {
    getLastRow: () => cells.length - 1,
    getLastColumn: () => Math.max(...cells.map((row) => row.length)) - 1,
    getRowHeight: () => 20,
    getColumnWidth: () => 64,
    getMergedRanges: () =>
      merges.map((merge) => ({
        getRow: () => merge.row,
        getColumn: () => merge.column,
        getHeight: () => merge.rows,
        getWidth: () => merge.columns,
      })),
    getRange: ((row: number, column: number, numRows: number = 1, numColumns: number = 1) => {
      const grid = (pick: (cell: FakeCell | undefined) => unknown) =>
        Array.from({ length: numRows }, (_, r) =>
          Array.from({ length: numColumns }, (_, c) => pick(at(row + r, column + c))),
        )
      return {
        getDisplayValues: () => grid((cell) => cell?.text ?? '') as string[][],
        getCellDatas: () => grid((cell) => ({ v: cell?.value ?? cell?.text })) as object[][],
        getCellStyleData: () => at(row, column)?.style ?? null,
        getCellData: () => null,
      }
    }) as PrintWorksheet['getRange'],
  }
  return {
    ...worksheet,
    getSheetId: () => name,
    getSheetName: () => name,
    isSheetHidden: () => hidden,
  }
}

const sales = sheet(
  'Sales',
  [
    [{ text: 'Quarterly sales', style: { bl: 1 } }, { text: '' }],
    [{ text: 'Q1' }, { text: '$1,200.00', value: 1200 }],
  ],
  [{ row: 0, column: 0, rows: 1, columns: 2 }],
)
const notes = sheet('Notes & <ideas>', [[{ text: '<script>alert(1)</script>' }]])

describe('HTML export', () => {
  beforeEach(() => setModuleLang('en'))

  it('the workbook exports one standalone HTML table per sheet', () => {
    const html = workbookHtml('Report', [
      { name: 'Sales', worksheet: sales },
      { name: 'Notes & <ideas>', worksheet: notes },
    ])
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<html lang="en-US">')
    expect(html).toContain('<title>Report</title>')
    expect(html.match(/<table/g)).toHaveLength(2)
    expect(html.match(/<h2>/g)).toHaveLength(2)
    expect(html).toContain('<h2>Sales</h2>')
    expect(html).toContain('<h2>Notes &amp; &lt;ideas&gt;</h2>')
    // values as displayed, the merge and the cell's bold kept
    expect(html).toContain('$1,200.00')
    expect(html).toMatch(/<td rowspan="1" colspan="2" style="[^"]*font-weight:700/)
    // one style element of its own
    expect(html.match(/<style>/g)).toHaveLength(1)
  })

  it('the HTML export carries no script and no external address', async () => {
    const lazy = { current: null }
    const workbook = {
      getSheets: () => [sales, sheet('Hidden', [[{ text: 'secret' }]], [], true), notes],
    }
    const request = await workbookHtmlRequest({
      univerRef: { current: { univerAPI: { getActiveWorkbook: () => workbook } } },
      lazyWorkbookRef: lazy,
    } as never)
    expect(request).toMatchObject({ fileName: 'Book1.html' })
    const html = (request as { content: string }).content
    // hidden sheets stay out
    expect(html).not.toContain('secret')
    expect(html.match(/<table/g)).toHaveLength(2)
    expect(html).not.toMatch(/<script/i)
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).not.toMatch(/https?:|\/\/|url\(|\ssrc=|\shref=|@import/i)
  })
})
