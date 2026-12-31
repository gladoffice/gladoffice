// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Paste a table (docs/spec/conversions.md, Slides and Design).
import { describe, expect, it } from 'vitest'
import { clearToast, lastToast } from '../../dev/src/toasts'
import { GLAD_CLIPBOARD, pasteRoute } from './paste-route'
import { createPastedTable, parseHtmlTable, parseTsv, tableFromClipboard } from './paste-table'

const deck = { width: 1920, height: 1080 }

describe('paste a table', () => {
  it('an HTML table and TSV text paste as a table element', () => {
    // as Excel copies: HTML with the table and the same cells as TSV; one table, from the HTML
    const html =
      '<html><head><style>td{color:red}</style></head><body><!--StartFragment-->' +
      '<table><tr><th>Region</th><th>Q1</th></tr>' +
      '<tr><td>North<br>East</td><td>&nbsp;12 <b>k</b></td></tr></table><!--EndFragment--></body></html>'
    const text = 'Region\tQ1\nNorth East\t12 k\n'
    expect(pasteRoute({ typing: false, types: ['text/html', 'text/plain'], html, text })).toBe(
      'table',
    )
    const cells = tableFromClipboard(html, text)!
    expect(cells.map((r) => r.map((c) => c.text))).toEqual([
      ['Region', 'Q1'],
      ['North\nEast', '12 k'],
    ])
    const table = createPastedTable(cells, deck)
    expect(table.type).toBe('table')
    expect(table.columns).toHaveLength(2)
    expect(table.rows).toHaveLength(2)
    expect(table.width).toBe(table.columns.reduce((a, b) => a + b, 0))
    expect(table.rows[1]!.cells[0]!.text).toBe('North\nEast')

    // TSV only (a plain-text table), with a quoted cell holding a tab, a break and a quote
    const tsv = 'a\tb\tc\r\n1\t"x\ty\nz ""q"""\t3\r\n'
    expect(pasteRoute({ typing: false, types: ['text/plain'], html: '', text: tsv })).toBe('table')
    expect(tableFromClipboard('', tsv)!.map((r) => r.map((c) => c.text))).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x\ty\nz "q"', '3'],
    ])
    // one row, one column or ragged rows are no table: they paste as text
    expect(parseTsv('a\tb')).toBeNull()
    expect(parseTsv('a\nb')).toBeNull()
    expect(parseTsv('a\tb\nc')).toBeNull()

    // spans become merges; markup and scripts never reach the cells
    const merged = parseHtmlTable(
      '<table><tr><td colspan="2">Head<script>alert(1)</script></td><td rowspan="2">R</td></tr>' +
        '<tr><td><img src="https://example.com/x.png" onerror="alert(1)">A</td><td>B</td></tr></table>',
    )!
    expect(merged[0]).toEqual([
      { text: 'Head', colSpan: 2 },
      { text: '', merged: true },
      { text: 'R', rowSpan: 2 },
    ])
    expect(merged[1]).toEqual([{ text: 'A' }, { text: 'B' }, { text: '', merged: true }])

    // the editor's own copied elements win over a table on the same clipboard
    expect(
      pasteRoute({ typing: false, types: [GLAD_CLIPBOARD, 'text/plain'], html: '', text: tsv }),
    ).toBe('own')
  })

  it('a table longer than 500 rows says that its first 500 came in', () => {
    const text = (rows: number) => 'a\tb\n'.repeat(rows)
    const html = (rows: number) => `<table>${'<tr><td>a</td><td>b</td></tr>'.repeat(rows)}</table>`
    clearToast()
    expect(tableFromClipboard('', text(500))).toHaveLength(500)
    expect(tableFromClipboard(html(500), '')).toHaveLength(500)
    expect(lastToast()).toBeNull()
    expect(tableFromClipboard('', text(501))).toHaveLength(500)
    expect(lastToast()?.text).toBe('501 rows (first 500)')
    expect(tableFromClipboard(html(620), text(620))).toHaveLength(500)
    expect(lastToast()?.text).toBe('620 rows (first 500)')
  })

  it('a pasted row span ends with its row group', () => {
    const html =
      '<table><tbody><tr><th rowspan="0">North</th><td>A</td></tr>' +
      '<tr><td>B</td></tr></tbody><tbody><tr><th>South</th><td>C</td></tr></tbody></table>'
    const table = createPastedTable(tableFromClipboard(html, '', true)!, deck)
    expect(table.rows.map((row) => row.cells)).toEqual([
      [{ text: 'North', rowSpan: 2 }, { text: 'A' }],
      [{ text: '', merged: true }, { text: 'B' }],
      [{ text: 'South' }, { text: 'C' }],
    ])
  })

  it('pasted cells keep pre-wrapped text and consecutive breaks', () => {
    const html =
      '<table><tr><td style="white-space: pre-wrap"><span>A\nB\tC</span></td>' +
      '<td dir="rtl">سلام<br><br>ب</td><td><p>First<br></p>\n<p>Second</p></td><td><br></td></tr></table>'
    const table = createPastedTable(tableFromClipboard(html, '', true)!, deck)
    expect(table.rows[0]!.cells.map((cell) => cell.text)).toEqual([
      'A\nB\tC',
      'سلام\n\nب',
      'First\nSecond',
      '',
    ])
  })

  it('text around a table is not dropped: the clipboard pastes as its text', () => {
    const table = '<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>'
    const text = 'a\tb\n1\t2\n'
    expect(
      tableFromClipboard(`<p>Intro</p>${table}<p>End</p>`, `Intro\n${text}End`, true),
    ).toBeNull()
    const second = '<table><tr><td>second</td></tr></table>'
    expect(tableFromClipboard(table + second, `${text}second`, true)).toBeNull()
    expect(tableFromClipboard(`<style>td{}</style>${table}<p>&nbsp;</p>`, text, true)).toHaveLength(
      2,
    )
    // chart data takes the first table wherever it is
    expect(tableFromClipboard(`<p>Intro</p>${table}`, text)).toHaveLength(2)
  })

  it('text pasted inside a text box stays text', () => {
    const html = '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>'
    expect(
      pasteRoute({ typing: true, types: ['text/html', 'text/plain'], html, text: 'a\tb\nc\td' }),
    ).toBe('text')
    // prose without tabs on the canvas is no table either
    expect(pasteRoute({ typing: false, types: ['text/plain'], html: '', text: 'one\ntwo' })).toBe(
      'other',
    )
  })
})
