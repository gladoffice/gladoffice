// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The browser print pages (src/web/print-pages.ts): the print-html layout cut into
// paper-size pages with their headers and footers, for Print and Export PDF.
import { FontCache } from '@univerjs/engine-render'
import { beforeAll, describe, expect, it } from 'vitest'

import { buildSheetPrintPayload, type PrintWorksheet } from '../src/renderer/print-html'
import { paperInches } from '../src/renderer/print-paper'
import { countPages, pageStarts } from '../src/renderer/print-scale'
import { resolveEffectivePageSetup, type EffectivePageSetup } from '../src/renderer/print-settings'
import {
  buildPrintPages,
  gladofficeFamilies,
  officeAliasRules,
  scriptFallbackRules,
  type AreaMetrics,
} from '../src/web/print-pages'

const PT = 96 / 72
const round = (value: number) => Math.round(value * 100) / 100

type Merge = { row: number; column: number; rows: number; columns: number }

function worksheet(rows: number, merges: Merge[] = [], columns = 2): PrintWorksheet {
  const value = (row: number, column: number) =>
    row < rows && column < columns ? `R${row + 1}C${column + 1}` : ''
  return {
    getLastRow: () => rows - 1,
    getLastColumn: () => columns - 1,
    getRowHeight: () => 20,
    getColumnWidth: () => 100,
    getMergedRanges: () =>
      merges.map((merge) => ({
        getRow: () => merge.row,
        getColumn: () => merge.column,
        getHeight: () => merge.rows,
        getWidth: () => merge.columns,
      })),
    getRange: ((row: number, column: number, numRows: number = 1, numColumns: number = 1) => {
      const grid = Array.from({ length: numRows }, (_, r) =>
        Array.from({ length: numColumns }, (_, c) => value(row + r, column + c)),
      )
      return {
        getDisplayValues: () => grid,
        getCellDatas: () => grid.map((line) => line.map((v) => ({ v }))),
        getCellStyleData: () => null,
        getCellData: () => null,
      }
    }) as PrintWorksheet['getRange'],
  }
}

function setup(overrides: Partial<EffectivePageSetup> = {}): EffectivePageSetup {
  return {
    orientation: 'portrait',
    paperSize: 9,
    scale: 100,
    fitToWidth: 0,
    fitToHeight: 0,
    fitToPage: false,
    margins: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
    printGridlines: false,
    printHeadings: false,
    printAreas: [],
    printTitles: null,
    header: null,
    footer: null,
    firstPage: null,
    evenPages: null,
    headerFooterScaleWithDoc: true,
    headerFooterPictures: [],
    ...overrides,
  }
}

/** jsdom has no layout: rows measure at their stated height (in pt). */
function measure(area: HTMLElement): AreaMetrics {
  const height = (row: HTMLTableRowElement) =>
    Number(/height:([\d.]+)pt/.exec(row.getAttribute('style') ?? '')?.[1] ?? 0) * PT
  const table = area.querySelector('table')!
  let top = 0
  let stripPx: number | undefined
  for (const row of Array.from(table.tHead?.rows ?? [])) {
    if (row.hasAttribute('data-title-row')) stripPx ??= top
    // the strip of column letters states no height
    top += height(row) || 14 * PT
  }
  const headPx = top
  const rows = Array.from(table.tBodies[0]?.rows ?? []).map((row) => {
    const box = { top, height: height(row) }
    top += box.height
    return box
  })
  const visuals = Array.from(area.querySelectorAll(':scope > .pv'), (visual) => {
    const style = visual.getAttribute('style') ?? ''
    const pt = (name: string) => Number(new RegExp(`${name}:\\s*([\\d.]+)pt`).exec(style)?.[1] ?? 0)
    return { top: pt('top') * PT, height: pt('height') * PT }
  })
  return { headPx, stripPx: stripPx ?? headPx, rows, visuals }
}

function pages(html: string): HTMLElement[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return Array.from(doc.querySelectorAll<HTMLElement>('.sheet-page'))
}

function render(rows: number, overrides: Partial<EffectivePageSetup> = {}, merges: Merge[] = []) {
  const request = buildSheetPrintPayload(
    worksheet(rows, merges),
    setup(overrides),
    'Book.pdf',
    'Data',
  )
  const source = new DOMParser().parseFromString(request.html, 'text/html')
  return { request, pages: pages(buildPrintPages(source, request, measure)) }
}

// jsdom has no canvas: text measures 5.3px a character
beforeAll(() => {
  ;(FontCache as unknown as { _context: unknown })._context = {
    font: '',
    textBaseline: 'alphabetic',
    measureText: (text: string) => ({
      width: text.length * 5.3,
      fontBoundingBoxAscent: 12,
      fontBoundingBoxDescent: 3,
      actualBoundingBoxAscent: 12,
      actualBoundingBoxDescent: 3,
    }),
  }
})

describe('pageStarts', () => {
  it('pageStarts breaks pages where countPages counts them', () => {
    const area = { repeatedHeightPt: 30, rowHeightsPt: [100, 100, 40, 300, 10, 10, 120] }
    for (const capacity of [100, 150, 250, 400, 1000]) {
      const starts = pageStarts(area, capacity)
      expect(starts[0]).toBe(0)
      expect(starts.length, String(capacity)).toBe(countPages([area], capacity))
    }
    expect(pageStarts(area, 250)).toEqual([0, 2, 3, 4])
    expect(pageStarts({ repeatedHeightPt: 0, rowHeightsPt: [] }, 100)).toEqual([0])
  })
})

describe('a right-to-left sheet on paper', () => {
  const rtlPages = (texts: string[], overrides: Partial<EffectivePageSetup> = {}) => {
    const sheet = worksheet(1, [], texts.length)
    const read = sheet.getRange
    sheet.getRange = ((row: number, column: number, rows: number = 1, columns: number = 1) => ({
      ...read(row, column, rows, columns),
      getDisplayValues: () => [texts.slice(column, column + columns)],
      getCellDatas: () => [texts.slice(column, column + columns).map((v) => ({ v }))],
    })) as PrintWorksheet['getRange']
    sheet.getSheet = () => ({
      getRowVisible: () => true,
      getColVisible: () => true,
      getConfig: () => ({ rightToLeft: 1 }),
    })
    const at = { fromRow: 0, fromColumn: 1, toRow: 0, toColumn: 1, offsetXPx: 20, offsetYPx: 0 }
    const visual = { id: 'c', ...at, widthPx: 40, heightPx: 10, html: 'chart' }
    const request = buildSheetPrintPayload(sheet, setup(overrides), 'Book.pdf', 'Data', undefined, {
      visuals: [visual],
      css: '',
    })
    const source = new DOMParser().parseFromString(request.html, 'text/html')
    return pages(buildPrintPages(source, request, measure))
  }
  const row = ['one', 'two', 'three', 'four', 'five']

  it('its columns, charts and headings stand from the right', () => {
    const [page] = rtlPages(row, { printHeadings: true })
    const area = page!.querySelector<HTMLElement>('.area')!
    expect(area.dir).toBe('rtl')
    expect(area.style.right).toBe('0px')
    expect(area.querySelector('table')!.dir).toBe('rtl')
    // row headings 24pt, column A 75pt, then 20 px into column B
    expect(area.querySelector<HTMLElement>('.pv')!.style.right).toBe('114pt')
  })

  it('a page after the first shows the columns further left', () => {
    const printed = rtlPages(row, { scale: 200 })
    expect(printed.length).toBe(2)
    const shift = printed[1]!.querySelector<HTMLElement>('.sheet-page-shift')!
    expect(shift.style.marginRight).toBe('-300px')
    expect(shift.style.marginLeft).toBe('')
  })

  it('text runs on into the next columns at its left, and Arabic text stands at the right', () => {
    const [page] = rtlPages(['مرحبا 2026 بكم', '', 'three'])
    const first = page!.querySelector('td')!
    expect(first.style.textAlign).toBe('right')
    expect(first.style.direction).toBe('rtl')
    expect(first.querySelector<HTMLElement>('.ov')!.style.left).toBe('-75pt')
  })
})

describe('buildPrintPages', () => {
  it('print pages repeat the title rows on every page', () => {
    // 20px rows; A4 portrait between 0.75in margins holds 978px: the title row and 47
    // body rows a page
    const { pages: printed } = render(100, { printTitles: '1:1' })
    expect(printed.length).toBe(3)
    for (const page of printed) {
      expect(page.querySelector('thead')?.textContent).toContain('R1C1')
    }
    expect(printed[0]!.textContent).toContain('R2C1')
    // the page body shows rows up to its own last one, not the next page's
    const second = printed[1]!.querySelector('tbody')!.textContent
    expect(second).not.toContain('R2C1')
    expect(printed[2]!.textContent).toContain('R100C1')
  })

  it('title rows below the first row stay in their place and repeat on the pages after them', () => {
    const { pages: printed } = render(100, { printTitles: '3:4', printHeadings: true })
    const texts = printed.map((page) =>
      Array.from(page.querySelectorAll('tr'), (row) => /R\d+C1/.exec(row.textContent!)?.[0] ?? ''),
    )
    expect(texts[0]!.slice(0, 6)).toEqual(['', 'R1C1', 'R2C1', 'R3C1', 'R4C1', 'R5C1'])
    // (978 - 18.67) / 20 = 47 rows, then two of them are the titles
    expect(texts[0]).toHaveLength(48)
    expect(texts[1]!.slice(0, 4)).toEqual(['', 'R3C1', 'R4C1', 'R48C1'])
    expect(texts[1]).toHaveLength(48)
    expect(texts.flat()).toContain('R100C1')
  })

  it('pages before the title rows and an area that ends above them have none', () => {
    const { pages: printed } = render(100, { printTitles: '60:60' })
    expect(printed.map((page) => page.querySelector('thead')?.textContent)).toEqual([
      '',
      '',
      'R60C1R60C2',
    ])
    const { pages: above } = render(100, { printTitles: '60:60', printAreas: ['A1:B9'] })
    expect(above[0]!.querySelector('thead')?.textContent).toBe('')
    // rows above the area repeat on all of its pages
    const { pages: below } = render(100, { printTitles: '2:2', printAreas: ['A10:B90'] })
    expect(below.map((page) => page.querySelector('thead')?.textContent)).toEqual([
      'R2C1R2C2',
      'R2C1R2C2',
    ])
  })

  it('fit to page counts title rows below the first row once on the first page', () => {
    // 49 rows whose text takes 15.75pt on one page of 733.68pt
    const fit = { fitToPage: true, fitToWidth: 1, fitToHeight: 1 }
    const { request, pages: printed } = render(49, { ...fit, printTitles: '3:3' })
    expect(request.scale).toBeCloseTo(733.68 / 771.75, 2)
    expect(printed).toHaveLength(1)
  })

  it('a merge across a page break keeps its cells on the next page', () => {
    // A46:A50 is merged; page 1 holds rows 1 to 48
    const { pages: printed } = render(60, {}, [{ row: 45, column: 0, rows: 5, columns: 1 }])
    expect(printed.length).toBe(2)
    const second = printed[1]!
    // the copy starts at the merge, slid up behind the (empty) head
    const rows = Array.from(second.querySelectorAll('.area tbody tr'))
    expect(rows[0]!.textContent).toBe('R46C1R46C2')
    expect(rows[3]!.textContent).toBe('R49C2')
    expect(second.querySelector<HTMLElement>('.area')!.style.top).toBe('-60px')
    expect(second.querySelector('.sheet-page-clip')!.getAttribute('style')).toBe('height:240px')
  })

  it('print pages fill in the page number and page count', () => {
    const { pages: printed } = render(100, { footer: { center: 'Page &P of &N' } })
    expect(printed.length).toBe(3)
    expect(printed.map((page) => page.querySelector('.sheet-page-footer')?.textContent)).toEqual([
      'Page 1 of 3',
      'Page 2 of 3',
      'Page 3 of 3',
    ])
    expect(printed[0]!.querySelector('.sheet-page-header')).toBeNull()
  })

  it('page numbers start where the file says, and tell the even pages', () => {
    const { pages: printed } = render(100, {
      firstPageNumber: 4,
      footer: { center: '&P/&N' },
      evenPages: { header: null, footer: { center: 'even &P' } },
    })
    expect(printed.map((page) => page.querySelector('.sheet-page-footer')?.textContent)).toEqual([
      'even 4',
      '5/3',
      'even 6',
    ])
  })

  it('first-page and even-page headers replace the default one', () => {
    const { pages: printed } = render(100, {
      header: { center: 'Odd' },
      firstPage: { header: { center: 'First' }, footer: null },
      evenPages: { header: { left: 'Even' }, footer: null },
    })
    expect(printed.map((page) => page.querySelector('.sheet-page-header')?.textContent)).toEqual([
      'First',
      'Even',
      'Odd',
    ])
  })

  it('file titles repeat at the left of centred pages in across-first order', () => {
    const saved = resolveEffectivePageSetup(
      {},
      {
        paperSize: 9,
        overThenDown: true,
        horizontalCentered: true,
        verticalCentered: true,
      },
      { printTitles: "'Q,1'!$A:$B,'Q,1'!$1:$1", printArea: "'Q,1'!$C$1:$I$4" },
    )
    const sheet = worksheet(4, [], 9)
    sheet.getSheet = () => ({ getRowVisible: () => true, getColVisible: (c) => c !== 1 })
    const request = buildSheetPrintPayload(sheet, { ...saved, rowBreaks: [2] }, 'Book', 'Q,1')
    const doc = new DOMParser().parseFromString(request.html, 'text/html')
    const printed = pages(buildPrintPages(doc, request, measure))
    expect(printed).toHaveLength(4)
    expect(printed.map((p) => p.querySelector('tbody td')?.textContent)).toEqual([
      'R2C1',
      'R2C1',
      'R3C1',
      'R3C1',
    ])
    expect(printed[1]!.querySelector('thead')?.textContent).toBe('R1C1R1C3R1C4R1C5R1C6R1C7R1C8R1C9')
    expect(printed[1]!.querySelector<HTMLElement>('.sheet-page-window')!.style.width).toBe('100px')
    const last = printed[3]!.querySelector<HTMLElement>('.sheet-page-band')!
    expect(last.style.left).toBe('179.76px')
    expect(last.style.top).toBe('459.12px')
  })

  it('fit to width reserves title columns on each page', () => {
    const saved = resolveEffectivePageSetup(
      {},
      {
        paperSize: 9,
        fitToPage: true,
        fitToWidth: 2,
        fitToHeight: 0,
      },
      { printTitles: 'S!$A:$B' },
    )
    const request = buildSheetPrintPayload(worksheet(1, [], 13), saved, 'Book', 'S')
    expect(request.scale).toBeCloseTo(659.52 / 800, 2)
    const doc = new DOMParser().parseFromString(request.html, 'text/html')
    const printed = pages(buildPrintPages(doc, request, measure))
    expect(printed).toHaveLength(2)
    expect(printed[1]!.querySelector<HTMLElement>('.sheet-page-window')!.style.width).toBe('200px')
  })

  it('title columns inside the print area stay in their place and repeat on the pages after them', () => {
    // six 100px columns fit on a page; B and C are the titles
    const layOut = (columns: number, over: Partial<EffectivePageSetup> = {}) => {
      const request = buildSheetPrintPayload(
        worksheet(1, [], columns),
        setup({ titleColumns: { start: 1, end: 2 }, ...over }),
        'Book',
        'S',
      )
      const doc = new DOMParser().parseFromString(request.html, 'text/html')
      const cells = Array.from(doc.querySelectorAll('tbody td'), (cell) => cell.textContent)
      const printed = pages(buildPrintPages(doc, request, measure)).map((page) =>
        Array.from(page.querySelectorAll<HTMLElement>('.sheet-page-window'), (window) => [
          window.style.left,
          window.style.width,
          window.querySelector<HTMLElement>('.sheet-page-shift')?.style.marginLeft ?? '',
        ]),
      )
      return { request, cells, printed }
    }
    const { cells, printed } = layOut(12)
    expect(cells.slice(0, 4)).toEqual(['R1C1', 'R1C2', 'R1C3', 'R1C4'])
    expect(printed).toEqual([
      [['0px', '600px', '']],
      [
        ['0px', '200px', '-100px'],
        ['200px', '400px', '-600px'],
      ],
      [
        ['0px', '200px', '-100px'],
        ['200px', '200px', '-1000px'],
      ],
    ])
    // a page that starts among the titles, or before them, repeats none
    expect(layOut(4, { colBreaks: [2] }).printed).toEqual([
      [['0px', '200px', '']],
      [['0px', '200px', '-200px']],
    ])
    // an area that ends before them has none, one after them has them on every page
    expect(layOut(8, { printAreas: ['A1:A1', 'E1:F1'] }).cells).toEqual([
      'R1C1',
      'R1C2',
      'R1C3',
      'R1C5',
      'R1C6',
    ])
    // a merge with rows above the titles keeps the repeated head's columns; one from a title row
    // on says its text once
    const rowsOf = (titles: string, merge: Merge, breaks: number[]) => {
      const request = buildSheetPrintPayload(
        worksheet(6, [merge]),
        setup({ printTitles: titles, rowBreaks: breaks }),
        'Book',
        'S',
      )
      const doc = new DOMParser().parseFromString(request.html, 'text/html')
      return ['thead tr', 'tbody tr'].map((rows) =>
        Array.from(doc.querySelectorAll(rows), (row) =>
          Array.from((row as HTMLTableRowElement).cells, (cell) => cell.textContent),
        ),
      )
    }
    expect(rowsOf('3:3', { row: 1, column: 0, rows: 2, columns: 1 }, [4])[0]).toEqual([
      ['R2C1', 'R3C2'],
    ])
    const [head, rest] = rowsOf('1:1', { row: 0, column: 0, rows: 2, columns: 1 }, [])
    expect(head).toEqual([['R1C1', 'R1C2']])
    expect(rest![0]).toEqual(['', 'R2C2'])
    // the titles take no room on the first of the pages they are fitted to
    const fit = { fitToPage: true, fitToWidth: 2, fitToHeight: 0 }
    const fitted = layOut(12, fit)
    expect(fitted.request.scale).toBeCloseTo(659.52 / 700, 2)
    expect(fitted.printed).toHaveLength(2)
    // a picture the second page would cut moves there whole, and counts so in the scale
    const picture = {
      id: 'v1',
      fromRow: 0,
      fromColumn: 5,
      toRow: 0,
      toColumn: 6,
      offsetXPx: 0,
      offsetYPx: 0,
      widthPx: 180,
      heightPx: 20,
      html: '<img>',
    }
    const request = buildSheetPrintPayload(
      worksheet(1, [], 10),
      setup({ titleColumns: { start: 1, end: 2 }, ...fit }),
      'Book',
      'S',
      new Map(),
      { visuals: [picture], css: '' },
    )
    expect(request.scale).toBeCloseTo(659.52 / 700, 2)
    const doc = new DOMParser().parseFromString(request.html, 'text/html')
    expect(pages(buildPrintPages(doc, request, measure))).toHaveLength(2)
  })

  it('columns that do not fit across the page print on further pages, down then over', () => {
    // ten 100px columns; A4 portrait between 0.7in margins is 659px wide: columns 1-6,
    // then 7-10. 60 rows of 20px are two pages down.
    const request = buildSheetPrintPayload(
      worksheet(60, [], 10),
      setup({ printHeadings: true }),
      'Book.pdf',
      'Data',
    )
    const source = new DOMParser().parseFromString(request.html, 'text/html')
    const printed = pages(buildPrintPages(source, request, measure))
    expect(printed.length).toBe(4)
    const windows = (page: HTMLElement) =>
      Array.from(page.querySelectorAll<HTMLElement>('.sheet-page-window'), (window) => ({
        left: window.style.left,
        width: window.style.width,
        shift: window.querySelector<HTMLElement>('.sheet-page-shift')?.style.marginLeft ?? '',
      }))
    const heading = 24 * PT
    // the row headings, then the page's columns beside them
    const band = (first: number, count: number) => [
      { left: '0px', width: `${round(heading)}px`, shift: '' },
      {
        left: `${round(heading)}px`,
        width: `${count * 100}px`,
        shift: `${-round(heading + first * 100)}px`,
      },
    ]
    expect(windows(printed[0]!)).toEqual(band(0, 6))
    expect(windows(printed[1]!)).toEqual(band(0, 6))
    expect(windows(printed[2]!)).toEqual(band(6, 4))
    expect(windows(printed[3]!)).toEqual(band(6, 4))
    // down then over: the second page carries on the rows of the first columns
    expect(printed[1]!.querySelector('tbody')!.textContent).toContain('R60C1')
    expect(printed[2]!.querySelector('tbody')!.textContent).toContain('R1C7')
    // a sheet that fits across keeps one window-less page per row band
    expect(render(60).pages.map((page) => page.querySelector('.sheet-page-window'))).toEqual([
      null,
      null,
    ])
  })

  const firstRows = (printed: HTMLElement[]) =>
    printed.map((page) => /R(\d+)C/.exec(page.querySelector('tbody')!.textContent ?? '')?.[1])

  it('a manual page break starts a page, down and across', () => {
    const { pages: printed } = render(60, { rowBreaks: [10], printTitles: '1:1' })
    // rows 2-10, then as many as fit from row 11 on
    expect(firstRows(printed)).toEqual(['2', '11', '58'])
    expect(printed[1]!.querySelector('thead')!.textContent).toContain('R1C1')

    const request = buildSheetPrintPayload(
      worksheet(3, [], 5),
      setup({ colBreaks: [2] }),
      'Book.pdf',
      'Data',
    )
    const source = new DOMParser().parseFromString(request.html, 'text/html')
    const across = pages(buildPrintPages(source, request, measure))
    expect(
      across.map((page) => page.querySelector<HTMLElement>('.sheet-page-window')!.style.width),
    ).toEqual(['200px', '300px'])
  })

  it('a manual page break outside the printed rows adds no page', () => {
    const area = { printAreas: ['A11:B30'] }
    // before the area, at its first row and after its last
    expect(render(60, { ...area, rowBreaks: [5, 10, 30, 40] }).pages).toHaveLength(1)
    expect(firstRows(render(60, { ...area, rowBreaks: [20] }).pages)).toEqual(['11', '21'])
  })

  it('a manual page break on a hidden row starts the page at the next row that prints', () => {
    const hidden = (row: number) => row >= 10 && row <= 12
    const sheet = {
      ...worksheet(20),
      getSheet: () => ({ getRowVisible: (row: number) => !hidden(row), getColVisible: () => true }),
    }
    const request = buildSheetPrintPayload(sheet, setup({ rowBreaks: [11] }), 'Book.pdf', 'Data')
    const source = new DOMParser().parseFromString(request.html, 'text/html')
    expect(firstRows(pages(buildPrintPages(source, request, measure)))).toEqual(['1', '14'])
  })

  it('text running past the page prints its tail on the page to the right', () => {
    // A and B are 300px; B1's 100 characters (530px) end at 300 + 4 + 530 = 834px, so the
    // range runs on over C to F (64px each, to 856px). A4 portrait between 0.7in margins
    // is 659px wide: A and B on the first page, C to F on the second.
    const text = 'a'.repeat(100)
    const sheet: PrintWorksheet = {
      getLastRow: () => 0,
      getLastColumn: () => 1,
      getRowHeight: () => 20,
      getColumnWidth: (column) => (column < 2 ? 300 : 64),
      getMergedRanges: () => [],
      getRange: ((row: number, column: number, numRows: number = 1, numColumns: number = 1) => {
        const grid = Array.from({ length: numRows }, (_, r) =>
          Array.from({ length: numColumns }, (_, c) =>
            row + r === 0 && column + c === 1 ? text : '',
          ),
        )
        return {
          getDisplayValues: () => grid,
          getCellDatas: () => grid.map((line) => line.map((v) => ({ v }))),
          getCellStyleData: () => null,
          getCellData: () => null,
        }
      }) as PrintWorksheet['getRange'],
    }
    const request = buildSheetPrintPayload(sheet, setup(), 'Book.pdf', 'Data')
    const source = new DOMParser().parseFromString(request.html, 'text/html')
    const printed = pages(buildPrintPages(source, request, measure))
    expect(printed.length).toBe(2)
    const window = (page: HTMLElement) => {
      const box = page.querySelector<HTMLElement>('.sheet-page-window')!
      return {
        width: box.style.width,
        shift: box.querySelector<HTMLElement>('.sheet-page-shift')?.style.marginLeft ?? '',
      }
    }
    expect(window(printed[0]!)).toEqual({ width: '600px', shift: '' })
    expect(window(printed[1]!)).toEqual({ width: '256px', shift: '-600px' })
    // B1's text box reaches over C to F, so the second page shows its tail
    const tail = printed[1]!.querySelector<HTMLElement>('.ov')!
    expect(tail.textContent).toBe(text)
    expect(tail.style.right).toBe(`${-round(256 * 0.75)}pt`)
  })

  it('paper size follows the orientation', () => {
    expect(paperInches('A4', false)).toEqual({ width: 8.27, height: 11.69 })
    expect(paperInches('A4', true)).toEqual({ width: 11.69, height: 8.27 })
    expect(paperInches({ width: 5.5, height: 8.5 }, true)).toEqual({ width: 8.5, height: 5.5 })
    const { pages: landscape } = render(10, { orientation: 'landscape' })
    expect(landscape[0]!.getAttribute('style')).toContain('width:11.69in;height:8.27in')
    const html = buildPrintPages(
      new DOMParser().parseFromString(render(1).request.html, 'text/html'),
      render(1).request,
      measure,
    )
    expect(html).toContain('size:8.27in 11.69in')
  })
})

describe('charts on the page', () => {
  /** ten 100px columns and 60 rows of 20px, with a chart at the given cell and size (px) */
  const withChart = (fromRow: number, fromColumn: number, widthPx: number, heightPx: number) => {
    const chart = {
      id: 'chart',
      fromRow,
      fromColumn,
      toRow: fromRow,
      toColumn: fromColumn,
      offsetXPx: 0,
      offsetYPx: 0,
      widthPx,
      heightPx,
      html: '<figure class="xlsx-chart">Revenue</figure>',
    }
    const request = buildSheetPrintPayload(
      worksheet(60, [], 10),
      setup(),
      'Book.pdf',
      'Data',
      new Map(),
      { visuals: [chart], css: '' },
    )
    const source = new DOMParser().parseFromString(request.html, 'text/html')
    return pages(buildPrintPages(source, request, measure))
  }
  const bandWidths = (printed: HTMLElement[]) =>
    printed.map((page) => page.querySelector<HTMLElement>('.sheet-page-window')?.style.width)

  it('a page break moves before a chart that fits on one page', () => {
    // across: columns 1-6 fit (659px), but a 200px chart from column F (500px) would be cut at
    // 600px, so the first pages take columns 1-5 and the chart starts the next ones
    expect(bandWidths(withChart(0, 5, 200, 100))).toEqual(['500px', '500px', '500px', '500px'])
    // down: a 200px chart near the foot of the first page moves whole to the second
    const down = withChart(40, 0, 200, 200)
    expect(down[0]!.querySelector('.pv')).toBeNull()
    expect(down[1]!.querySelector('.pv')).not.toBeNull()
  })

  it('a chart larger than a page is still cut', () => {
    expect(bandWidths(withChart(0, 5, 800, 100))).toEqual(['600px', '600px', '400px', '400px'])
  })

  it('columns with nothing to print make no page', () => {
    // six 100px columns of text and a 200px chart whose anchor ends where column G starts:
    // the used range reaches G, which alone would be a blank page across
    const chart = {
      id: 'chart',
      fromRow: 0,
      fromColumn: 0,
      toRow: 10,
      toColumn: 6,
      offsetXPx: 0,
      offsetYPx: 0,
      widthPx: 200,
      heightPx: 100,
      html: '<figure class="xlsx-chart">Revenue</figure>',
    }
    const request = buildSheetPrintPayload(
      worksheet(60, [], 6),
      setup(),
      'Book.pdf',
      'Data',
      new Map(),
      { visuals: [chart], css: '' },
    )
    const source = new DOMParser().parseFromString(request.html, 'text/html')
    expect(pages(buildPrintPages(source, request, measure))).toHaveLength(2)
  })
})

describe('chart sheet print', () => {
  it('a chart sheet prints its chart on one page, scaled to the printable area', () => {
    const chart = {
      id: 'chart',
      fromRow: 0,
      fromColumn: 0,
      toRow: 0,
      toColumn: 0,
      offsetXPx: 0,
      offsetYPx: 0,
      widthPx: 977,
      heightPx: 638,
      html: '<figure class="xlsx-chart">Revenue</figure>',
    }
    const request = buildSheetPrintPayload(
      worksheet(1, [], 1),
      setup({ orientation: 'landscape' }),
      'Book.pdf',
      'Chart',
      new Map(),
      { visuals: [chart], css: '' },
      { chartSheet: true },
    )
    const source = new DOMParser().parseFromString(request.html, 'text/html')
    const printed = pages(buildPrintPages(source, request, measure))
    expect(printed).toHaveLength(1)
    expect(printed[0]!.textContent).toContain('Revenue')
    // A4 landscape less 0.7in side margins: the chart fills the width, keeping its shape
    const box = /width:\s*([\d.]+)pt;\s*height:\s*([\d.]+)pt/.exec(
      printed[0]!.querySelector<HTMLElement>('.pv')!.getAttribute('style')!,
    )!
    const printableWidthPt = (11.69 - 1.4) * 72
    expect(Number(box[1])).toBeCloseTo(printableWidthPt, 0)
    expect(Number(box[1]) / Number(box[2])).toBeCloseTo(977 / 638, 2)
    // the page shows the whole chart, not one row of the grid
    const clip = printed[0]!.querySelector<HTMLElement>('.sheet-page-clip')!
    expect(Number(/height:([\d.]+)px/.exec(clip.getAttribute('style')!)![1])).toBeCloseTo(
      Number(box[2]) * PT,
      0,
    )
    // no cell text or gridlines of the empty grid
    expect(printed[0]!.textContent).not.toContain('R1C1')
  })
})

describe('GladOffice fonts in the print frame', () => {
  it('finds the GladOffice families the layout names, each once', () => {
    const html =
      `<td style="font-family:'Pacifico',Calibri,'Helvetica Neue',Arial,sans-serif">a</td>` +
      `<td style="font-family:'Calibri',Calibri,Arial,sans-serif">b</td>` +
      `<td style="font-family:'Pacifico',Calibri,sans-serif">c</td>`
    expect(gladofficeFamilies(html, { Pacifico: {}, Inter: {} })).toEqual(['Pacifico'])
  })

  it('the print frame lays Calibri, Calibri Light and Aptos out in Carlito when they are not installed', () => {
    // docs/spec/fonts.md, Sheets: the grid's aliases (styles.css), so printed text has the
    // widths the grid draws and the run-on measure uses
    const rules = officeAliasRules('https://example.test/app/')
    const faces = rules.match(/@font-face\s*\{[^}]*\}/g) ?? []
    const of = (family: string) => faces.filter((face) => face.includes(`font-family:'${family}'`))
    for (const family of ['Calibri', 'Calibri Light', 'Aptos']) {
      const own = of(family)
      // regular, bold, italic, bold italic
      expect(own).toHaveLength(4)
      for (const face of own) {
        // an installed face first, then the bundled Carlito at an absolute URL
        expect(face.indexOf(`local('${family}`)).toBeGreaterThan(-1)
        expect(face.indexOf(`local('${family}`)).toBeLessThan(face.indexOf('url('))
        expect(face).toMatch(/url\('https:\/\/example\.test\/[^']*Carlito[^']*\.woff2'\)/)
      }
    }
    expect(
      of('Calibri').some((face) => /font-weight:\s*700/.test(face) && /Carlito-Bold\b/.test(face)),
    ).toBe(true)
    expect(
      of('Aptos').some((face) => /font-style:\s*italic/.test(face) && /Carlito-Italic/.test(face)),
    ).toBe(true)
  })

  it("the print frame carries the editor page's CJK and Arabic fallbacks", () => {
    // the CLI's office page expands these into GladOffice slices (office-script-faces.ts);
    // the frame is a document of its own, so without them CJK fell to the system's fonts
    const sheet = (href: string | null, rules: string[]) =>
      ({ href, cssRules: rules.map((cssText) => ({ cssText })) }) as unknown as CSSStyleSheet
    const hidden = {
      href: 'https://other.test/x.css',
      get cssRules(): CSSRuleList {
        throw new DOMException('cross-origin', 'SecurityError')
      },
    } as unknown as CSSStyleSheet
    const rules = scriptFallbackRules(
      [
        sheet('https://example.test/assets/app.css', [
          `@font-face { font-family: "Noto Sans Arabic"; src: url("./NotoSansArabic.woff2") format("woff2"); }`,
          `@font-face { font-family: "Carlito"; src: url("./Carlito.woff2") format("woff2"); }`,
          `.cell { font-family: "Noto Sans CJK GO"; }`,
        ]),
        hidden,
        sheet(null, [
          `@font-face { font-family: "Noto Sans CJK GO"; src: url("/fonts/notosanssc/han.woff2") format("woff2"); unicode-range: U+4e00-9fff; }`,
        ]),
      ],
      'https://example.test/app/',
    )
    expect(rules).toEqual([
      `@font-face { font-family: "Noto Sans Arabic"; src: url("https://example.test/assets/NotoSansArabic.woff2") format("woff2"); }`,
      `@font-face { font-family: "Noto Sans CJK GO"; src: url("https://example.test/fonts/notosanssc/han.woff2") format("woff2"); unicode-range: U+4e00-9fff; }`,
    ])
    // the cells fall back to them before the generic family
    const { html } = buildSheetPrintPayload(worksheet(1), setup(), 'Book.pdf', 'Data')
    expect(html).toMatch(/'Noto Sans CJK GO', 'Noto Sans Arabic', sans-serif/)
  })
})
