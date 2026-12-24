// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Hidden rows and columns, and the rows a filter hides, stay out of Print, Export PDF and
// Export HTML as in Excel (docs/spec/editors/spreadsheet.md, Hidden rows and columns on
// paper); CSV and JSON keep them.
import {
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  type IWorkbookData,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { FontCache, UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets/facade'
import '@univerjs/sheets-filter/facade'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setModuleLang, t } from '../src/renderer/i18n/locale'
import { buildSheetPrintPayload, type PrintWorksheet } from '../src/renderer/print-html'
import { installPageBreakPreview } from '../src/renderer/page-break-preview'
import { resolveEffectivePageSetup, type EffectivePageSetup } from '../src/renderer/print-settings'
import type { PrintVisual } from '../src/renderer/print-visuals'
import { workbookHtml, workbookHtmlRequest } from '../src/renderer/table-export'
import { disposeGrids, openedCsv } from './helpers/live-grid'

const univers: Univer[] = []
beforeEach(() => {
  setModuleLang('en')
  // jsdom has no canvas: text measures 7px a character
  vi.spyOn(FontCache, 'getMeasureText').mockImplementation(
    (text: string) => ({ width: text.length * 7 }) as never,
  )
})
afterEach(() => {
  vi.restoreAllMocks()
  disposeGrids()
  univers.splice(0).forEach((univer) => univer.dispose())
})

/** A live sheet of `rows` × `columns` cells named like their address, every row 20px high
 * and every column 100px wide. */
function grid(rows: number, columns: number, sheet: Partial<IWorkbookData['sheets'][string]> = {}) {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  univers.push(univer)
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFilterPlugin)
  const cellData: Record<number, Record<number, { v: string }>> = {}
  for (let r = 0; r < rows; r += 1) {
    cellData[r] = {}
    for (let c = 0; c < columns; c += 1)
      cellData[r]![c] = { v: `${String.fromCharCode(65 + c)}${r + 1}` }
  }
  const workbook = FUniver.newAPI(univer).createWorkbook({
    id: 'hidden',
    sheetOrder: ['s'],
    sheets: {
      s: {
        id: 's',
        name: 'S',
        rowCount: 60,
        columnCount: 20,
        defaultRowHeight: 20,
        defaultColumnWidth: 100,
        cellData,
        ...sheet,
      },
    },
  })
  univer.__getInjector().get(IUniverInstanceService).focusUnit('hidden')
  return workbook.getActiveSheet()
}

function print(
  worksheet: unknown,
  overrides: Partial<EffectivePageSetup> = {},
  visuals: PrintVisual[] = [],
) {
  const setup = { ...resolveEffectivePageSetup({}, null, null), ...overrides }
  const payload = buildSheetPrintPayload(
    worksheet as PrintWorksheet,
    setup,
    'Book.pdf',
    'S',
    undefined,
    { visuals, css: '' },
  )
  const doc = new DOMParser().parseFromString(payload.html, 'text/html')
  const rows = (part: string) =>
    Array.from(doc.querySelectorAll(`${part} > tr`), (row) =>
      Array.from(row.children, (cell) => cell.textContent),
    )
  return { payload, doc, head: rows('thead'), body: rows('tbody') }
}

const chart = (at: Partial<PrintVisual>): PrintVisual => ({
  id: 'v1',
  fromRow: 0,
  fromColumn: 0,
  toRow: 4,
  toColumn: 2,
  offsetXPx: 10,
  offsetYPx: 5,
  widthPx: 200,
  heightPx: 80,
  html: '<i>chart</i>',
  ...at,
})

describe('hidden rows and columns on paper', () => {
  it('Page Break Preview gives hidden rows and columns no size', () => {
    const sheet = grid(40, 9)
    const starts = (hide = () => {}) => {
      hide()
      const at: Record<string, number> = {}
      type Range = ReturnType<typeof sheet.getRange>
      Object.assign(sheet, {
        addFloatDomToRange: (range: Range, _layer: unknown, _layout: unknown, key: string) => {
          at[key] = key.includes('-col-') ? range.getColumn() : range.getRow()
        },
      })
      installPageBreakPreview(
        { univerAPI: { registerComponent: () => ({ dispose() {} }) } } as never,
        sheet as never,
        resolveEffectivePageSetup({ paperSize: 9 }, null, null),
        { rowBreaks: [], colBreaks: [] },
        { rows: 40, columns: 9 },
        'p',
      )
      return [at['p-row-0'], at['p-col-0']]
    }
    // A4 with normal margins holds 48 rows of 20px and 6 columns of 100px
    expect(starts()).toEqual([undefined, 6])
    expect(starts(() => sheet.hideColumns(1, 2))).toEqual([undefined, 8])
    sheet.setRowHeights(0, 40, 40)
    expect(starts()).toEqual([24, 8])
    expect(starts(() => sheet.hideRows(0, 10))).toEqual([34, 8])
  })

  it('hidden rows and columns stay out of Print, Export PDF and Export HTML', async () => {
    const { sheet, exported, json } = await openedCsv(
      'Name,Salary\r\nAnn,111\r\nSECRETROW,222\r\nBob,333\r\n',
    )
    sheet.hideRows(2, 1)
    sheet.hideColumns(1, 1)
    const { doc, body } = print(sheet)
    expect(body).toEqual([['Name'], ['Ann'], ['Bob']])
    expect(doc.querySelectorAll('col')).toHaveLength(1)
    const html = workbookHtml('t', [{ name: 'S', worksheet: sheet as never }])
    expect(html).toContain('Bob')
    expect(html).not.toMatch(/SECRETROW|Salary|111|222/)
    // a CSV and a JSON keep them, as Excel's CSV does
    expect(await exported()).toContain('SECRETROW,222')
    expect(JSON.stringify(await json('[]'))).toContain('SECRETROW')
  })

  it('rows a filter hides stay out of the print', () => {
    const sheet = grid(5, 2)
    sheet
      .getRange('A1:B5')
      .createFilter()!
      .setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['A2', 'A5'] } })
    expect(print(sheet).body.map(([first]) => first)).toEqual(['A1', 'A2', 'A5'])
  })

  it('headings name the rows and columns that print, and hidden title rows do not repeat', () => {
    const sheet = grid(5, 3)
    sheet.hideRows(1, 1)
    sheet.hideColumns(1, 1)
    const { head, body } = print(sheet, { printHeadings: true, printTitles: '1:2' })
    expect(head).toEqual([
      ['', 'A', 'C'],
      ['1', 'A1', 'C1'],
    ])
    expect(body).toEqual([
      ['3', 'A3', 'C3'],
      ['4', 'A4', 'C4'],
      ['5', 'A5', 'C5'],
    ])
  })

  it('a merge spans the rows and columns that print and keeps its text', () => {
    const merged = (startRow: number, startColumn: number, endRow: number, endColumn: number) => ({
      startRow,
      startColumn,
      endRow,
      endColumn,
    })
    // A1:C3 loses its first row and column, D4:E5 its last row
    const sheet = grid(5, 5, { mergeData: [merged(0, 0, 2, 2), merged(3, 3, 4, 4)] })
    sheet.hideRows(0, 1)
    sheet.hideRows(4, 1)
    sheet.hideColumns(0, 1)
    const { doc, body } = print(sheet)
    expect(body).toEqual([
      ['A1', 'D2', 'E2'],
      ['D3', 'E3'],
      ['B4', 'C4', 'D4'],
    ])
    const spans = Array.from(doc.querySelectorAll('td[rowspan]'), (cell) => [
      cell.getAttribute('rowspan'),
      cell.getAttribute('colspan'),
    ])
    expect(spans).toEqual([
      ['2', '2'],
      ['1', '2'],
    ])
  })

  it('a hidden area prints no page, and a sheet hidden whole prints nothing', () => {
    const sheet = grid(5, 2)
    sheet.hideRows(0, 2)
    const { doc } = print(sheet, { printAreas: ['A1:B2', 'A4:B5'] })
    expect(doc.querySelectorAll('.area')).toHaveLength(1)
    expect(() => print(sheet, { printAreas: ['A1:B2'] })).toThrow(/nothing to print/i)
    // Export HTML keeps the heading of such a sheet and writes the others
    sheet.hideRows(0, 5)
    const html = workbookHtml('t', [{ name: 'Gone', worksheet: sheet as never }])
    expect(html).toContain('<h2>Gone</h2>')
    expect(html).not.toContain('<table')
  })

  it('fit to page counts the rows and columns that print', () => {
    const fit = { fitToPage: true, fitToWidth: 1, fitToHeight: 1 }
    const sheet = grid(5, 12)
    expect(print(sheet, fit).payload.scale).toBeLessThan(0.6)
    sheet.hideColumns(2, 10)
    expect(print(sheet, fit).payload.scale).toBe(1)
  })

  it('only the cells that print count against the limit of 50,000', async () => {
    // 1,000 rows of 52 columns
    const sheet = grid(1, 1, {
      rowCount: 1000,
      columnCount: 60,
      cellData: { 0: { 0: { v: 'first' } }, 999: { 51: { v: 'last' } } },
    })
    const html = () =>
      workbookHtmlRequest({
        univerRef: {
          current: { univerAPI: { getActiveWorkbook: () => ({ getSheets: () => [sheet] }) } },
        },
        lazyWorkbookRef: { current: null },
      } as never)
    expect(() => print(sheet)).toThrow(/52,000 cells/)
    expect(await html()).toBe(t('appHtmlExportTooLarge'))
    sheet.hideRows(1, 990)
    const { body } = print(sheet)
    expect([body.length, body[0]![0], body[9]![51]]).toEqual([10, 'first', 'last'])
    expect(await html()).toMatchObject({ content: expect.stringContaining('last') })
  })

  it('a chart shrinks by the hidden rows and columns under it and goes with them', () => {
    const sheet = grid(8, 4)
    sheet.hideRows(1, 2)
    sheet.hideColumns(0, 1)
    const box = (visual: PrintVisual) =>
      print(sheet, {}, [visual]).doc.querySelector<HTMLElement>('.pv')
    // rows 2 and 3 (40 of its 80px) and column A (from 10px in: 90 of its 200px) are hidden
    const drawn = box(chart({}))!
    expect(drawn.style.left).toBe('0pt')
    expect(drawn.style.top).toBe('3.75pt')
    expect(drawn.style.width).toBe('82.5pt')
    expect(drawn.style.height).toBe('30pt')
    const content = drawn.firstElementChild as HTMLElement
    expect(content.style.width).toBe('200px')
    expect(content.style.transform).toBe('scale(0.55,0.5)')
    // below them it moves up whole
    const below = box(chart({ fromRow: 4, toRow: 7, fromColumn: 1, toColumn: 3, heightPx: 40 }))!
    expect(below.style.height).toBe('30pt')
    expect((below.firstElementChild as HTMLElement).style.transform).toBe('')
    // over hidden rows alone it does not print
    expect(box(chart({ fromRow: 1, toRow: 3, offsetYPx: 0, heightPx: 40 }))).toBeNull()
  })

  it('text in a hidden row or column adds no column for its run-on', () => {
    const long = 'x'.repeat(100)
    const sheet = grid(2, 2, {
      cellData: { 0: { 0: { v: 'A1' } }, 1: { 0: { v: long } } },
    })
    expect(print(sheet).doc.querySelectorAll('col').length).toBeGreaterThan(2)
    sheet.hideRows(1, 1)
    expect(print(sheet).doc.querySelectorAll('col')).toHaveLength(1)
  })
})
