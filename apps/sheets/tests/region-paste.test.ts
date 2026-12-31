// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files: Univer's own
// clipboard service and paste hooks over a live grid.
import { Blob } from 'node:buffer'
import { CellValueType, DocumentDataModel } from '@univerjs/core'
import { ISheetClipboardService, PREDEFINED_HOOK_NAME_PASTE } from '@univerjs/sheets-ui'
import { afterEach, expect, it } from 'vitest'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { provideRegionPaste } from '../src/renderer/region-paste-loader'
import { trickyBook } from './helpers/formula-book'
import { disposeGrids, openedCsv } from './helpers/live-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { sheetClipboard } from './helpers/sheet-clipboard'

afterEach(() => {
  disposeGrids()
  useRegionFormats(undefined)
})

async function grid(region: string | undefined, date1904 = false) {
  useRegionFormats(region)
  const { runtime, sheet } = await openedCsv('x,y\n')
  const injector = runtime.univer.__getInjector()
  let copied = { text: '', html: '' }
  const clipboard = sheetClipboard(
    injector,
    () => sheet.getSheet(),
    async (text, html) => void (copied = { text, html }),
  )
  injector.add([
    ISheetClipboardService,
    { useValue: clipboard as unknown as ISheetClipboardService },
  ])
  const messages: string[] = []
  provideRegionPaste(
    runtime,
    () => date1904,
    (message) => messages.push(message),
  )
  return {
    sheet,
    clipboard,
    undo: () => runtime.univerAPI.undo(),
    copy: async (address: string) => {
      sheet.getRange(address).activate()
      await clipboard.copy!()
      return copied
    },
    paste: async (address: string, text: string, html = '') => {
      sheet.getRange(address).activate()
      expect(await clipboard.legacyPaste!(html, text, undefined), String(messages)).toBe(true)
    },
    pasteAs: async (address: string, html: string, type: string) => {
      sheet.getRange(address).activate()
      expect(await clipboard._pasteHTML!(html, type)).toBe(true)
    },
    raw: (address: string) => {
      const range = sheet.getRange(address)
      return sheet.getSheet().getCellRaw(range.getRow(), range.getColumn())
    },
    // the app draws a format's spaces as no-break ones
    shown: (address: string) => sheet.getRange(address).getDisplayValue().replaceAll('\u00a0', ' '),
  }
}

const COLUMN = ['1.234', '1,5', '1.234,56', '1.5.2024', '5,50 €', '007', 'Preis 1.5']

it('plain text reopens with the values used by SUM', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(trickyBook({ L2: 549, L3: { f: 'SUM(L1:L2)' }, N2: { f: '1+1' } }))
  provideRegionPaste(b.runtime, () => false, expect.fail)
  const sheet = b.sheet('Ledger')
  sheet.getRange('L1').activate()
  await b.clipboard.legacyPaste!('', '10')
  sheet.getRange('O2').setNumberFormat('@')
  sheet.getRange('M1').activate()
  await b.clipboard.legacyPaste!('', '1,234.50\t12%\t3/4/2024\n007\t10\t007')
  sheet.getRange('M3').activate()
  await b.clipboard.legacyPaste!('', '007')
  useRegionFormats('DE')
  sheet.getRange('N3').activate()
  await b.clipboard.paste!({
    types: ['text/plain'],
    getType: async () => new Blob(['1.234,50\t12%\t<item>']),
  })
  await b.settle()
  const values = sheet.getRange('L1:P3').getRawValues()
  const again = await liveWorkbook(await b.save(), 'again.xlsx')
  expect(values).toEqual([
    [10, 1234.5, 0.12, 45355, null],
    [549, 7, 10, '007', null],
    [559, 7, 1234.5, 0.12, '<item>'],
  ])
  expect(again.sheet('Ledger').getRange('L1:P3').getRawValues()).toEqual(values)
})

it('plain text keeps empty edge cells with Paste and the keyboard', async () => {
  const { sheet, clipboard, paste } = await grid(undefined)
  const text = '\t42\n30\t'
  sheet.getRange('A1:B4').setValue(1)
  sheet.getRange('A1').activate()
  await clipboard.paste!({ types: ['text/plain'], getType: async () => new Blob([text]) })
  await paste('A3', text)
  const block = ['', 42, 30, '']
  expect(sheet.getRange('A1:B4').getRawValues().flat()).toEqual([...block, ...block])
})

it('a quoted cell of plain text keeps its line breaks, tabs and quotes', async ({
  onTestFinished,
}) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(trickyBook({}))
  provideRegionPaste(b.runtime, () => false, expect.fail)
  // the grid's skeleton lends Univer the document it reads a cell with line breaks into
  const reader = b.clipboard as unknown as { _htmlToUSM: Record<string, unknown> }
  reader._htmlToUSM._getCurrentSkeleton = () => ({
    skeleton: {
      getBlankCellDocumentModel: () => ({
        documentModel: new DocumentDataModel({ id: 'd', body: { dataStream: '\r\n' } } as never),
      }),
    },
  })
  const paste = async (address: string, text: string) => {
    b.sheet('Ledger').getRange(address).activate()
    expect(await b.clipboard.legacyPaste!('', text)).toBe(true)
  }
  await paste('L1', 'Name\t"North\r\nEast <1>"\t5\r\n"a\tb"\t"say ""hi"""\t"6"\r\n')
  // one cell alone, as Excel copies it
  await paste('L5', '"one\ntwo"\n')
  // a quote that does not hold the whole cell is part of the text
  await paste('L7', '"Hi," she said\t5" pipe\n"open\tend')
  // one cell alone without a line end after it
  await paste('L9', '"say ""hi"""')
  await paste('L10', '"Hello"')
  await paste('L11', '"Hi," she said')
  const again = await liveWorkbook(await b.save(), 'again.xlsx')
  expect(again.sheet('Ledger').getRange('L9:L11').getRawValues().flat()).toEqual([
    'say "hi"',
    'Hello',
    '"Hi," she said',
  ])
  expect(again.sheet('Ledger').getRange('L1:N8').getRawValues()).toEqual([
    ['Name', 'North\nEast <1>', 5],
    ['a\tb', 'say "hi"', 6],
    [null, null, null],
    [null, null, null],
    ['one\ntwo', null, null],
    [null, null, null],
    ['"Hi," she said', '5" pipe', null],
    ['"open', 'end', null],
  ])
})

it('a column pasted in Germany is read as Germany writes it', async () => {
  const g = await grid('DE')
  await g.paste('B2', `${COLUMN.join('\n')}\n`)
  const cells = COLUMN.map((_, i) => g.raw(`B${i + 2}`)?.v)
  expect(cells).toEqual([1234, 1.5, 1234.56, 45413, 5.5, 7, 'Preis 1.5'])
  expect(COLUMN.map((_, i) => g.shown(`B${i + 2}`))).toEqual([
    '1.234',
    '1,5',
    '1.234,56',
    '1.5.2024',
    '5,50 €',
    '7',
    'Preis 1.5',
  ])
})

it('a value pasted alone is read as the Region writes it, and Undo takes it back', async () => {
  const g = await grid('GB')
  g.sheet.getRange('B2').setValue(7)
  g.sheet.getRange('B2').setNumberFormat('0.00')
  g.sheet.getRange('B2').setFontWeight('bold')
  await g.paste('B2', '3/4/2024')
  expect(g.raw('B2')).toMatchObject({ v: 45385, t: CellValueType.NUMBER })
  expect(g.shown('B2')).toBe('03/04/2024')
  expect(g.sheet.getRange('B2').getCellStyleData()?.bl).toBe(1)
  await g.undo()
  expect(g.shown('B2')).toBe('7.00')
  // a date in the United States only: it stays text, without a date's format
  await g.paste('B2', '5/15/2024')
  expect(g.raw('B2')).toMatchObject({ v: '5/15/2024', t: CellValueType.FORCE_STRING })
  expect(g.sheet.getRange('B2').getNumberFormat()).toBe('0.00')
})

it("a web table and Excel's cells are read by the Region and keep their formatting", async () => {
  const g = await grid('DE')
  await g.paste(
    'B2',
    '',
    '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><style>.xl1{mso-number-format:"Short Date"}</style>' +
      '<table><tr><td style="font-weight:bold">1.234</td><td class="xl1">01.05.2024</td><td>192.168.1.1</td></tr></table></html>',
  )
  expect(g.raw('B2')).toMatchObject({ v: 1234, t: CellValueType.NUMBER })
  expect(g.sheet.getRange('B2').getCellStyleData()?.bl).toBe(1)
  expect(g.raw('C2')).toMatchObject({ v: 45413, t: CellValueType.NUMBER })
  expect(g.shown('C2')).toBe('1.5.2024')
  expect(g.raw('D2')?.v).toBe('192.168.1.1')
  await g.undo()
  expect(['B2', 'C2', 'D2'].map((address) => g.raw(address)?.v ?? null)).toEqual([null, null, null])
  expect(g.sheet.getRange('B2').getCellStyleData()?.bl).not.toBe(1)
})

it('Paste Values keeps the format of the cell, and a Text cell keeps the text', async () => {
  const g = await grid('DE')
  g.sheet.getRange('B2').setNumberFormat('0.000')
  g.sheet.getRange('C2').setNumberFormat('@')
  const html = '<table><tr><td>1.234,5</td><td>1.234</td><td>1.5.2024</td></tr></table>'
  await g.pasteAs('B2', html, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE)
  expect(g.shown('B2')).toBe('1234,500')
  expect(g.raw('C2')).toMatchObject({ v: '1.234', t: CellValueType.STRING })
  expect(g.shown('D2')).toBe('1.5.2024')
})

it("Excel's number formats stay where their text has no mark another region reads", async () => {
  const g = await grid('DE')
  g.sheet.getRange('B2').setNumberFormat('0.00')
  await g.paste(
    'B2',
    '',
    '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><style>.a{mso-number-format:"00000"}' +
      '.b{mso-number-format:"0 \\0022kg\\0022"}.c{mso-number-format:"\\#\\,\\#\\#0"}</style>' +
      '<table><tr><td class="a">00123</td><td class="b">5 kg</td><td class="c">1.234</td></tr></table></html>',
  )
  expect(['B2', 'C2', 'D2'].map((address) => g.raw(address)?.v)).toEqual([123, 5, 1234])
  expect(['B2', 'C2', 'D2'].map(g.shown)).toEqual(['00123', '5 kg', '1.234'])
})

/** One row as Excel's HTML writes it: each cell's text and its number format in CSS. */
const excelRow = (...cells: [text: string, format: string][]) =>
  '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><style>td{mso-number-format:General}' +
  cells.map(([, format], i) => `.x${i}{mso-number-format:${format}}`).join('') +
  `</style><table><tr>${cells.map(([text], i) => `<td class="x${i}">${text}</td>`).join('')}</tr></table></html>`

it("cells of Excel's Text columns stay text and keep the format", async () => {
  const texts = ['1.10', '1/2', '007', 'TRUE', '=1+2', 'Apfel']
  const html = excelRow(...texts.map((text): [string, string] => [text, '"\\@"']))
  const addresses = ['B2', 'C2', 'D2', 'E2', 'F2', 'G2']
  for (const region of [undefined, 'DE']) {
    const g = await grid(region)
    g.sheet.getRange('C2').setNumberFormat('0.00')
    await g.paste('B2', '', html)
    expect(addresses.map((address) => g.raw(address)?.v)).toEqual(texts)
    expect(addresses.map((address) => g.sheet.getRange(address).getNumberFormat())).toEqual(
      texts.map(() => '@'),
    )
    await g.undo()
    expect(g.sheet.getRange('C2').getNumberFormat()).toBe('0.00')
    // Paste Values leaves the cell's format, and the text a text
    await g.pasteAs('B2', html, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE)
    expect(addresses.map((address) => g.raw(address)?.v)).toEqual(texts)
    expect(g.sheet.getRange('C2').getNumberFormat()).toBe('0.00')
    // so does Paste Formula, which takes a formula from the other cells
    const mixed = excelRow(['=1+2', '"\\@"'], ['=1+2', 'General'])
    await g.pasteAs('B8', mixed, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMULA)
    expect(['B8', 'C8'].map((at) => [g.raw(at)?.v ?? null, g.raw(at)?.f ?? null])).toEqual([
      ['=1+2', null],
      [null, '=1+2'],
    ])
    // All except borders leaves nothing of the way the format came
    await g.pasteAs('B4', html, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_BESIDES_BORDER)
    expect(g.raw('B4')).toMatchObject({ v: '1.10' })
    expect(g.raw('B4')?.custom ?? null).toBeNull()
    await g.pasteAs('B6', html, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMAT)
    expect(['B6', 'C6', 'G6'].map((at) => g.sheet.getRange(at).getNumberFormat())).toEqual([
      '@',
      '@',
      '@',
    ])
    expect(g.raw('C6')?.v ?? null).toBeNull()
  }
})

/** A cell as Google Sheets and LibreOffice (26.2) mark it; type 2 is a text, 3 a number. */
const marked = (text: string, type: number, more = '') =>
  `<td ${more} data-sheets-value='${JSON.stringify({ 1: type, 2: text })}'>${text}</td>`

it('text cells of Google Sheets and LibreOffice stay text, their numbers numbers', async () => {
  const texts = ['1.10', '1/2', '007', 'TRUE', '=1+2', 'Apfel']
  const row = texts.map((text) => marked(text, 2)).join('')
  const html = `<table><tr>${row}${marked('7', 3)}<td sdval="8" sdnum="1033;">8</td></tr></table>`
  const addresses = ['B2', 'C2', 'D2', 'E2', 'F2', 'G2']
  for (const region of [undefined, 'DE']) {
    const g = await grid(region)
    g.sheet.getRange('C2').setNumberFormat('0.00')
    await g.paste('B2', '', html)
    expect(addresses.map((address) => g.raw(address)?.v)).toEqual(texts)
    expect(g.raw('F2')?.f ?? null).toBeNull()
    // a text in a General cell: what is typed there next is read again
    expect(g.sheet.getRange('D2').getNumberFormat()).not.toBe('@')
    expect(['H2', 'I2'].map((address) => g.raw(address))).toMatchObject([
      { v: 7, t: CellValueType.NUMBER },
      { v: 8, t: CellValueType.NUMBER },
    ])
    await g.undo()
    expect(g.raw('B2')?.v ?? null).toBeNull()
    await g.pasteAs('B2', html, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE)
    expect(addresses.map((address) => g.raw(address)?.v)).toEqual(texts)
    expect(g.sheet.getRange('C2').getNumberFormat()).toBe('0.00')
  }
})

it('the Text format of Google Sheets and LibreOffice comes along', async () => {
  const g = await grid('DE')
  const google = marked('1.10', 2, `data-sheets-numberformat='{"1":1}'`)
  const libre = '<td align="left" sdnum="1033;0;@">1/2</td>'
  await g.paste('B2', '', `<table><tr>${google}${libre}</tr></table>`)
  expect(['B2', 'C2'].map((address) => g.raw(address)?.v)).toEqual(['1.10', '1/2'])
  expect(['B2', 'C2'].map((at) => g.sheet.getRange(at).getNumberFormat())).toEqual(['@', '@'])
})

it('a text in a column formatted as Text stays text, whatever it looks like', async () => {
  const g = await grid('DE')
  g.sheet.setColumnDefaultStyle(1, { n: { pattern: '@' } })
  g.sheet.getRange('B3').setFormula('=1+1')
  await g.paste('B2', 'TRUE\n=1+2\n1.10\n')
  const cells = ['TRUE', '=1+2', '1.10'].map((v) => ({ v, t: CellValueType.STRING }))
  expect(['B2', 'B3', 'B4'].map(g.raw)).toMatchObject(cells)
  expect(g.raw('B3')?.f ?? null).toBeNull()
  await g.paste('B5', 'TRUE')
  expect(g.raw('B5')).toMatchObject({ v: 'TRUE', t: CellValueType.STRING })
})

it("a date with hyphens is read in the Region's order, or its Excel format's", async () => {
  for (const region of ['IN', 'NL', 'DE']) {
    const g = await grid(region)
    const dayFirst = '"dd\\-mm\\-yyyy"'
    await g.paste(
      'B2',
      '',
      excelRow(
        ['01-05-2024', dayFirst],
        ['25-05-2024', dayFirst],
        ['01-05-2024', 'General'],
        ['05-01-2024', '"mm\\-dd\\-yyyy"'],
      ),
    )
    const cells = ['B2', 'C2', 'D2', 'E2']
    expect(cells.map((at) => g.raw(at)?.v)).toEqual([45413, 45437, 45413, 45413])
    expect(['B2', 'E2'].map(g.shown)).toEqual(['01-05-2024', '05-01-2024'])
  }
})

it("a number Excel's format draws in the Region keeps that format", async () => {
  const g = await grid('DE')
  const kg = '"0\\.0\\0022 kg\\0022"'
  await g.paste(
    'B2',
    '',
    excelRow(
      ['1,5 kg', kg],
      ['1,50', 'Fixed'],
      ['2,50', '"0\\.00"'],
      ['01.05.2024', '"dd\\.mm\\.yyyy"'],
    ),
  )
  expect(['B2', 'C2', 'D2', 'E2'].map((address) => g.raw(address)?.v)).toEqual([
    1.5, 1.5, 2.5, 45413,
  ])
  expect(['B2', 'D2', 'E2'].map(g.shown)).toEqual(['1,5 kg', '2,50', '01.05.2024'])
})

it('Britain reads a plus, a month in words and a month with its year', async () => {
  const g = await grid('GB')
  await g.paste('B2', '+1.25%\nMay 5, 2024\n1/2024\n')
  expect(['B2', 'B3', 'B4'].map((address) => g.raw(address)?.v)).toEqual([0.0125, 45417, 45292])
})

it('a pasted number takes the pasted style whole, as the cells Univer reads do', async () => {
  const g = await grid('DE')
  for (const address of ['B2', 'C2']) {
    g.sheet.getRange(address).setValue('old')
    g.sheet.getRange(address).setFontWeight('bold')
    g.sheet.getRange(address).setBackgroundColor('#ff0000')
  }
  const td = (text: string) => `<td style="font-style:italic">${text}</td>`
  await g.paste('B2', '', `<table><tr>${td('1,5')}${td('Apfel')}</tr></table>`)
  expect(g.raw('B2')?.v).toBe(1.5)
  const style = (address: string) => g.sheet.getRange(address).getCellStyleData()
  expect(style('B2')).toEqual(style('C2'))
  await g.undo()
  expect(style('B2')).toMatchObject({ bl: 1, bg: { rgb: '#ff0000' } })
})

it('a value pasted alone into a Text cell or column stays as it is', async () => {
  for (const region of [undefined, 'DE']) {
    const g = await grid(region)
    g.sheet.getRange('B2').setNumberFormat('@')
    g.sheet.setColumnDefaultStyle(2, { n: { pattern: '@' } })
    for (const address of ['B2', 'C2']) {
      await g.paste(address, '1/2')
      expect(g.raw(address), address).toMatchObject({ v: '1/2', t: CellValueType.STRING })
      expect(g.sheet.getRange(address).getNumberFormat(), address).toBe('@')
    }
  }
})

it('cells copied inside GladOffice keep their values', async () => {
  const g = await grid('DE')
  g.sheet.getRange('A3').setValue({ v: '1.234', t: CellValueType.FORCE_STRING })
  g.sheet.getRange('B3').setValue(1.23456)
  g.sheet.getRange('B3').setNumberFormat('0.00')
  const { text, html } = await g.copy('A3:B3')
  await g.paste('C5', text, html)
  expect(g.raw('C5')).toMatchObject({ v: '1.234', t: CellValueType.FORCE_STRING })
  expect(g.raw('D5')).toMatchObject({ v: 1.23456, t: CellValueType.NUMBER })
})

it('en-US reads a paste as before, and money and brackets as numbers', async () => {
  const g = await grid(undefined)
  await g.paste('B2', '1,234\n3/4/2024\n1,5\n-$1,234.50\n(1,234)\n25:30\n')
  expect([2, 3, 4, 5, 6, 7].map((row) => g.raw(`B${row}`)?.v)).toEqual([
    1234,
    45355,
    '1,5',
    -1234.5,
    -1234,
    1.0625,
  ])
  expect([5, 6, 7].map((row) => g.shown(`B${row}`))).toEqual(['-$1,234.50', '(1,234)', '25:30'])
})

it('a date pasted into a 1904 workbook counts from 1904', async () => {
  const g = await grid('DE', true)
  await g.paste('B2', '9.3.2016')
  expect(g.raw('B2')?.v).toBe(40976)
})
