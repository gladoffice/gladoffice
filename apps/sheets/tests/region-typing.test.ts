// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files
import { CellValueType, getNumfmtParseValueFilter, type ICellData } from '@univerjs/core'
import { AFTER_CELL_EDIT, SheetInterceptorService } from '@univerjs/sheets'
import { afterEach, expect, it, vi } from 'vitest'
import { regionFormats, useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import * as csv from '@gladoffice/xlsx-gateway/glad/csv-import'
import { csvImportValues } from '../src/renderer/data-tools-actions'
import {
  installRegionTyping,
  regionEditorCell,
  regionTypedCell,
} from '../src/renderer/region-typing'
import { disposeGrids, openedCsv } from './helpers/live-grid'

afterEach(() => {
  disposeGrids()
  useRegionFormats(undefined)
})
const NUMBER = CellValueType.NUMBER

it('a typed value is read as the Region writes it', () => {
  useRegionFormats('DE')
  expect(regionTypedCell({ v: '1,5' }, undefined, false)).toEqual({ v: 1.5, t: NUMBER })
  expect(regionTypedCell({ v: '1,56' }, '0.00', false)).toEqual({ v: 1.56, t: NUMBER })
  // the date takes the region's short date as its format
  expect(regionTypedCell({ v: '9.3.2016' }, undefined, false)).toEqual({
    v: 42438,
    t: NUMBER,
    s: { n: { pattern: 'd.m.yyyy' } },
  })
  // a cell formatted as a date keeps its format; the 1904 date system counts from 1904
  expect(regionTypedCell({ v: '9.3.2016' }, 'yyyy-mm-dd', true)).toEqual({ v: 40976, t: NUMBER })
  expect(
    regionTypedCell({ p: { body: { dataStream: '1.234,5\r\n' } } } as never, undefined, false),
  ).toMatchObject({ v: 1234.5, s: { n: { pattern: '#,##0.00' } } })
  // Univer would read these as en-US: they stay text
  const address = { v: '192.168.1.1' }
  expect(regionTypedCell(address, undefined, false)).toBe(address)
  for (const v of ['1.56', '3/31/2016'])
    expect(regionTypedCell({ v }, undefined, false)).toEqual({ v, t: CellValueType.FORCE_STRING })
  // Univer's own reading goes on for the rest, a Text format and formulas keep the text
  expect(regionTypedCell({ v: '9.3.2016 14:30' }, undefined, false)).toMatchObject({
    s: { n: { pattern: 'd.m.yyyy hh:mm' } },
  })
  const kept = [{ v: 'Apfel' }, { v: '14:30' }, { v: '007' }, { v: '=1.5*2' }, { f: '=A1' }]
  for (const cell of kept) expect(regionTypedCell(cell, undefined, false)).toBe(cell)
  expect(regionTypedCell({ v: '1,5' }, '@', false)).toEqual({ v: '1,5', t: CellValueType.STRING })

  useRegionFormats(undefined)
  const typed = { v: '3/9/2016' }
  expect(regionTypedCell(typed, undefined, false)).toBe(typed)
})

it('money, brackets and hours over 24 are numbers in every region', () => {
  const typed = (v: string, date1904 = false) => regionTypedCell({ v }, undefined, date1904)
  expect(typed('-$1,234.50')).toEqual({
    v: -1234.5,
    t: NUMBER,
    s: { n: { pattern: '$#,##0.00' } },
  })
  expect(typed('(1,234)')).toMatchObject({ v: -1234, t: NUMBER })
  // a duration has no date to move in a 1904 workbook
  expect(typed('25:30', true)).toMatchObject({ v: 1.0625, s: { n: { pattern: '[h]:mm' } } })
  const kept = [{ v: '1.5' }, { v: '14:30' }, { v: '$ab' }]
  for (const cell of kept) expect(regionTypedCell(cell, undefined, false)).toBe(cell)
  useRegionFormats('GB')
  expect(typed('£5.50')).toMatchObject({ v: 5.5, t: NUMBER })
  useRegionFormats('DE')
  expect(typed('5,50 €')).toMatchObject({ v: 5.5, t: NUMBER })
})

it('a month in words is no en-US date: Univer reads it', () => {
  useRegionFormats('GB')
  const typed = { v: 'May 5, 2024' }
  expect(regionTypedCell(typed, undefined, false)).toBe(typed)
  // a weekday's name does not say which number is the month
  const v = 'Mon 3/4/2024'
  expect(regionTypedCell({ v }, undefined, false)).toEqual({ v, t: CellValueType.FORCE_STRING })
})

it('a text typed into a column formatted as Text stays text', async () => {
  const { runtime, sheet } = await openedCsv('x,y\n')
  installRegionTyping(runtime, () => false)
  sheet.setColumnDefaultStyle(1, { n: { pattern: '@' } })
  const cells = runtime.univer.__getInjector().get(SheetInterceptorService).writeCellInterceptor
  // Univer's own reader (sheets-numfmt-ui) leaves only this type alone there
  cells.intercept(AFTER_CELL_EDIT, { priority: 0, handler: (value) => value })
  const typed = (column: number, cell: ICellData) =>
    cells.fetchThroughInterceptors(AFTER_CELL_EDIT)(cell, {
      worksheet: sheet.getSheet(),
      row: 4,
      col: column,
    } as never)
  for (const v of ['1.10', '1/2', '007'])
    expect(typed(1, { v })).toEqual({ v, t: CellValueType.FORCE_STRING })
  expect(typed(1, { v: '007', t: CellValueType.STRING })?.t).toBe(CellValueType.STRING)
  // as in Excel, a formula too
  expect(typed(1, { f: '=A1' })).toMatchObject({ v: '=A1', f: null, t: CellValueType.FORCE_STRING })
  expect(typed(2, { f: '=A1' })).toEqual({ f: '=A1' })
  expect(typed(2, { v: '007' })).toEqual({ v: '007' })
})

it('a formula typed with full-width signs is a formula, a line of them a text', async () => {
  const { runtime, sheet } = await openedCsv('x,y\n')
  installRegionTyping(runtime, () => false)
  sheet.setColumnDefaultStyle(1, { n: { pattern: '@' } })
  const cells = runtime.univer.__getInjector().get(SheetInterceptorService).writeCellInterceptor
  const typed = (column: number, cell: ICellData) =>
    cells.fetchThroughInterceptors(AFTER_CELL_EDIT)(cell, {
      worksheet: sheet.getSheet(),
      row: 4,
      col: column,
    } as never)
  expect(typed(2, { v: '＝ＳＵＭ（Ａ１，Ａ２）', f: null })).toMatchObject({
    f: '=SUM(A1,A2)',
    v: null,
  })
  // Univer took the half-width `=` for a formula already; the last bracket is added as it does
  expect(typed(2, { f: '=sum（Ａ１，Ａ２', v: null })).toMatchObject({ f: '=SUM(A1,A2)' })
  expect(typed(2, { v: '＝＝＝' })).toEqual({ v: '＝＝＝' })
  expect(typed(1, { v: '＝Ａ１' })).toMatchObject({ v: '＝Ａ１', t: CellValueType.FORCE_STRING })
})

/** What a typed text becomes, Univer's en-US reading included; null for a text. */
function valueOf(text: string): number | null {
  const cell = regionTypedCell({ v: text }, undefined, false)!
  if (cell.t) return cell.t === NUMBER ? Number(cell.v) : null
  return (getNumfmtParseValueFilter(text)?.v as number | undefined) ?? null
}

it('no region reads a date or a number in the order or marks of another', () => {
  const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' })
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
  const regions = letters.flatMap((a) => letters.map((b) => a + b)).filter((r) => names.of(r))
  expect(regions.length).toBeGreaterThan(240)
  const serial = (y: number, m: number, d: number) =>
    m > 12 ? null : Date.UTC(y, m - 1, d) / 86_400_000 + 25_569
  const wrong: string[] = []
  const check = (region: string, text: string, right: (number | null)[]) => {
    const value = valueOf(text)
    if (!right.includes(value)) wrong.push(`${region} ${text}: ${value}`)
  }
  const thisYear = new Date().getFullYear()
  for (const region of regions.filter((r) => r !== 'US')) {
    useRegionFormats(region)
    const { shortDate, decimal, group } = regionFormats()
    const order = [...new Set(shortDate.replace(/[^dmy]/g, ''))].join('')
    const dayFirst = order.indexOf('d') < order.indexOf('m')
    for (const [a, b] of [
      [1, 5],
      [5, 1],
      [25, 5],
      [5, 25],
      [11, 12],
    ] as const) {
      const [day, month] = dayFirst ? [a, b] : [b, a]
      const date = serial(2024, month, day)
      const [aa, bb] = [a, b].map((n) => String(n).padStart(2, '0')) as [string, string]
      for (const mark of ['-', '/', '.', ' ']) {
        const last = [aa, bb, '2024'].join(mark)
        // a space is no date's mark: the text stays
        check(region, last, order.startsWith('y') || mark === ' ' ? [date, null] : [date])
        check(region, [a, b, '24'].join(mark), [date, null])
        check(region, `${last} 14:30`, [date && date + 14.5 / 24, null])
        const first = order === 'ydm' ? serial(2024, b, a) : serial(2024, a, b)
        check(region, ['2024', aa, bb].join(mark), mark === ' ' ? [first, null] : [first])
        // `1.5` is a number where the point is the decimal mark
        const tenths = mark === decimal ? [Number(`${a}.${b}`)] : []
        check(region, [a, b].join(mark), [serial(thisYear, month, day), null, ...tenths])
      }
    }
    const named = serial(2024, 5, 1)
    for (const text of ['1 May 2024', 'May 1, 2024', '1-May-2024', '2024 May 1'])
      check(region, text, [named])
    check(region, '1-May-24', order.startsWith('y') ? [null] : [named])
    check(region, 'Mon 05-01-2024', [null])
    for (const [mark, text] of [
      [',', '1,234'],
      ['.', '1.234'],
    ] as const)
      check(region, text, [mark === group ? 1234 : mark === decimal ? 1.234 : null])
    for (const text of ['007', '+49', '5 %', '14:30', '1E5', '2024-05'])
      check(region, text, [getNumfmtParseValueFilter(text)!.v as number])
  }
  expect(wrong).toEqual([])
})

it('styled rich text is left to Univer', () => {
  useRegionFormats('DE')
  const body = (extra: object) => ({ p: { body: { dataStream: '102\r\n', ...extra } } }) as never
  const kept = [
    body({ textRuns: [{ st: 2, ed: 3, ts: { va: 3 } }] }),
    body({ paragraphs: [{ startIndex: 1 }, { startIndex: 3 }] }),
    body({ customRanges: [{ startIndex: 0, endIndex: 2, rangeId: 'l', rangeType: 0 }] }),
  ]
  for (const cell of kept) expect(regionTypedCell(cell, undefined, false)).toBe(cell)
  // bold digits are a number still, as Univer reads them
  expect(
    regionTypedCell(body({ textRuns: [{ st: 0, ed: 3, ts: { bl: 1 } }] }), undefined, false),
  ).toMatchObject({ v: 102, t: NUMBER })
})

it("the editor shows a number with the Region's decimal separator", () => {
  useRegionFormats('DE')
  expect(regionEditorCell({ v: 1.5, t: NUMBER })).toEqual({ v: '1,5', t: NUMBER })
  // Univer's percent text for a percent-formatted cell
  expect(regionEditorCell({ v: '150.5%', t: NUMBER })).toEqual({ v: '150,5%', t: NUMBER })
  const others = [
    { v: 1.5, f: '=3/2' },
    { v: '1.5', t: CellValueType.STRING },
    { v: 1, t: CellValueType.BOOLEAN },
    { v: 'x' },
  ]
  for (const cell of others) expect(regionEditorCell(cell)).toBe(cell)
  useRegionFormats('MX')
  expect(regionEditorCell({ v: 1.5 })).toEqual({ v: '1.5' })
  useRegionFormats(undefined)
  const cell = { v: 1.5 }
  expect(regionEditorCell(cell)).toBe(cell)
})

it('Data From Text/CSV reads by the Region', () => {
  const id = '123456789012345678'
  const file = `1,5;9.3.2016;192.168.1.1;${id};1.5;007\n`
  useRegionFormats('DE')
  const STRING = CellValueType.STRING
  expect(csvImportValues(file, csv, false)).toEqual([
    [
      { v: 1.5, t: NUMBER },
      { v: 42438, t: NUMBER, s: { n: { pattern: 'd.m.yyyy' } } },
      { v: '192.168.1.1', t: STRING },
      { v: id, t: STRING },
      { v: '1.5', t: STRING },
      { v: '007', t: STRING },
    ],
  ])
  expect(csvImportValues('9.3.2016\n', csv, true)?.[0]?.[0]).toMatchObject({ v: 40976 })
  // a grouped number keeps its groups, or stays General where its format would hide decimals
  expect(csvImportValues('1.234,5\n', csv, false)).toEqual([
    [{ v: 1234.5, t: NUMBER, s: { n: { pattern: '#,##0.00' } } }],
  ])
  expect(csvImportValues('1.234,5678\n', csv, false)).toEqual([[{ v: 1234.5678, t: NUMBER }]])
  // a decimal comma does not split a single column
  expect(csvImportValues('1,5\n2,25\n', csv, false)).toEqual([
    [{ v: 1.5, t: NUMBER }],
    [{ v: 2.25, t: NUMBER }],
  ])
  // integers split at the comma; a delimiter chosen by hand wins (spreadsheet.md, CSV delimiter)
  expect(csvImportValues('1,2,3\n', csv, false)).toEqual([
    [
      { v: 1, t: NUMBER },
      { v: 2, t: NUMBER },
      { v: 3, t: NUMBER },
    ],
  ])
  expect(csvImportValues('1,5\n', csv, false, { delimiter: ',' })).toEqual([
    [
      { v: 1, t: NUMBER },
      { v: 5, t: NUMBER },
    ],
  ])

  useRegionFormats(undefined)
  // codes and long numbers stay text in every region: the grid would make them numbers
  expect(csvImportValues(`1.5,1,5,9.3.2016,02134,${id}\n`, csv, false)).toEqual([
    [
      { v: 1.5, t: NUMBER },
      { v: 1, t: NUMBER },
      { v: 5, t: NUMBER },
      { v: '9.3.2016', t: STRING },
      { v: '02134', t: STRING },
      { v: id, t: STRING },
    ],
  ])
})

it('From Text/CSV reads a number with a space beside it, and no TRUE', () => {
  expect(csvImportValues('a, 12,TRUE\n', csv, false)?.[0]?.slice(1)).toEqual([
    { v: 12, t: NUMBER },
    { v: 'TRUE', t: CellValueType.STRING },
  ])
})

it('From Text/CSV parses a semicolon file once', () => {
  // the prose guard parses a ; or tab file to decide; its rows are the import's
  const parseCsv = vi.fn(csv.parseCsv)
  const parseCsvAuto = vi.fn(csv.parseCsvAuto)
  const read = { ...csv, parseCsv, parseCsvAuto }
  expect(csvImportValues('a;b\n1;2\n', read, false)).toEqual([
    [
      { v: 'a', t: CellValueType.STRING },
      { v: 'b', t: CellValueType.STRING },
    ],
    [
      { v: 1, t: NUMBER },
      { v: 2, t: NUMBER },
    ],
  ])
  expect(parseCsvAuto).toHaveBeenCalledOnce()
  expect(parseCsv).not.toHaveBeenCalled()
  expect(csv.parseCsvAuto('a;b\n1;2\n')).toEqual({
    rows: [
      ['a', 'b'],
      ['1', '2'],
    ],
    delimiter: { delimiter: ';', ambiguous: false },
  })
  // a delimiter chosen by hand is parsed as given
  csvImportValues('a;b\n', read, false, { delimiter: ',' })
  expect(parseCsv).toHaveBeenCalledOnce()
})

it('a typed US date counts from 1904 in a 1904 workbook', () => {
  useRegionFormats('US')
  expect(regionTypedCell({ v: '1/2/2021' }, 'yyyy-mm-dd', true)).toMatchObject({
    v: 42736,
    t: NUMBER,
  })
})
