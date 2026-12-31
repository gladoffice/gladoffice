// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Pictures in cells on paper (docs/spec/editors/spreadsheet.md, Drawings in cells).
import { FontCache } from '@univerjs/engine-render'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { placeInCell } from '../src/renderer/cell-picture-actions'
import { sheetPrintPayload } from '../src/renderer/page-layout-actions'
import { loadWorkbookVisuals } from '../src/renderer/visuals-loader'
import { buildPrintPages } from '../src/web/print-pages'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

const RED =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='

beforeEach(async () => {
  await loadWorkbookVisuals()
  // jsdom has no canvas: text measures 7px a character
  vi.spyOn(FontCache, 'getMeasureText').mockImplementation(
    (text: string) => ({ width: text.length * 7 }) as never,
  )
})
afterEach(async () => {
  vi.restoreAllMocks()
  await closeWorkbooks()
})

async function opened(bytes = trickyBook({}), name?: string) {
  const b = await liveWorkbook(bytes, name)
  const sheet = b.sheet('Ledger')
  sheet.setRowHeights(0, 60, 20)
  sheet.setColumnWidths(0, 12, 100)
  const print = async (...areas: string[]) => {
    const payload = await sheetPrintPayload(
      { requestVisualInstall: () => {} },
      sheet,
      b.state(),
      areas.length ? areas : undefined,
    )
    const doc = new DOMParser().parseFromString(payload.html, 'text/html')
    const pictures = [...doc.querySelectorAll('td')].flatMap((cell) => {
      const image = cell.querySelector('img')
      if (!image) return []
      const { left, top, width, height } = image.parentElement!.style
      const row = cell.parentElement as HTMLTableRowElement
      return [
        {
          part: row.parentElement!.localName,
          at: [row.sectionRowIndex, cell.cellIndex],
          span: [cell.rowSpan, cell.colSpan],
          box: [left, top, width, height],
          src: image.getAttribute('src'),
          text: cell.textContent,
        },
      ]
    })
    return { payload, doc, pictures }
  }
  const place = (row: number, column: number) =>
    placeInCell(b.runtime, b.state(), { sheetId: sheet.getSheetId(), row, column }, RED)
  return { ...b, sheet, print, place }
}

it("Print and Export PDF show the pictures in cells, placed ones and the file's", async () => {
  const b = await opened()
  b.place(1, 1)
  const shown = {
    part: 'tbody',
    at: [1, 1],
    span: [1, 1],
    box: ['0pt', '0pt', '75pt', '15pt'],
    src: RED,
    text: '',
  }
  expect((await b.print()).pictures).toEqual([shown])
  const again = await opened(await b.save(), 'again.xlsx')
  const { pictures, payload } = await again.print()
  expect(pictures).toEqual([shown])
  expect(payload.visualsMissing).toBeFalsy()
}, 60_000)

it('a picture in a merged cell fills it without its hidden lines, and is cut where the print area cuts the cell', async () => {
  const b = await opened()
  b.sheet.getRange('H20:J24').merge()
  b.place(19, 7)
  const whole = { span: [5, 3], box: ['0pt', '0pt', '225pt', '75pt'] }
  // the paper reaches as far as the cell with the picture
  expect((await b.print()).pictures).toMatchObject([{ ...whole, at: [19, 7] }])
  b.sheet.hideRows(19, 2)
  b.sheet.hideColumns(8, 1)
  expect((await b.print('H20:J24')).pictures).toMatchObject([
    { at: [0, 0], span: [3, 2], box: ['0pt', '0pt', '150pt', '45pt'] },
  ])
  b.sheet.showRows(19, 2)
  b.sheet.showColumns(8, 1)
  expect((await b.print('A1:H22')).pictures).toMatchObject([
    { at: [19, 7], span: [3, 1], box: ['0pt', '0pt', '225pt', '75pt'] },
  ])
  const cut = await b.print('I22:K24')
  expect(cut.pictures).toMatchObject([
    { at: [0, 0], span: [3, 2], box: ['-75pt', '-30pt', '225pt', '75pt'] },
  ])
  expect([...cut.doc.querySelectorAll('tbody tr')].map((row) => row.children.length)).toEqual([
    2, 1, 1,
  ])
}, 60_000)

it('a picture in a title row is on every page', async () => {
  const b = await opened()
  b.place(0, 1)
  b.state().editJournal.pageSetup.set(b.sheet.getSheetId(), { printTitles: '1:1' } as never)
  const { payload, doc, pictures } = await b.print('A1:C120')
  expect(pictures).toMatchObject([{ part: 'thead', at: [0, 1] }])
  const rows = [...doc.querySelectorAll('tbody tr')].map((_, i) => ({
    top: 20 * (i + 1),
    height: 20,
  }))
  const pages = buildPrintPages(doc, payload, () => ({
    headPx: 20,
    stripPx: 0,
    rows,
    visuals: [],
  }))
  const printed = new DOMParser().parseFromString(pages, 'text/html')
  const images = [...printed.querySelectorAll('.sheet-page')].map(
    (p) => p.querySelectorAll('img').length,
  )
  expect(images).toEqual([1, 1, 1])
}, 60_000)

it('text stops at a picture in the next cell', async () => {
  const b = await opened()
  const columns = async () => (await b.print()).doc.querySelectorAll('col').length
  const used = await columns()
  b.sheet.getRange('F30').setValue('a text far longer than its own cell is wide')
  const runsOn = async () => (await b.print('F30:H30')).doc.querySelectorAll('.ov').length
  expect([await runsOn(), await columns()]).toEqual([1, used + 1])
  b.place(29, 6)
  // and no longer widens the printed range
  expect([await runsOn(), await columns()]).toEqual([0, used])
}, 60_000)

it('says so when a picture in a printed cell cannot be read', async () => {
  const first = await opened()
  first.place(1, 1)
  const b = await opened(await first.save(), 'again.xlsx')
  vi.spyOn(window.desktopApi, 'readWorkbookMedia').mockRejectedValue(new Error('gone'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect((await b.print()).payload.visualsMissing).toBe(true)
  expect((await b.print('A5:B9')).payload.visualsMissing).toBeFalsy()
}, 60_000)
