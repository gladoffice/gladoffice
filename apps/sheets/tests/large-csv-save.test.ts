// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, CSV and TSV Save: a file of which the grid has only the rows
// near the screen.
import { afterEach, expect, it, vi } from 'vitest'
import { t } from '../src/renderer/i18n/locale'
import { recordBulkConstantFill } from '../src/renderer/edit-journal'
import { installFormulaViewInterceptor } from '../src/renderer/formula-view'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
import { preloadEntireWorkbook } from '../src/renderer/univer-sync'
import { textRequest } from '../src/web/text-save'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(async () => {
  await closeWorkbooks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const setMessage = () => {}

it('an edited file over 50,000 cells is saved with every row', async () => {
  const lines = Array.from({ length: 12_000 }, (_, at) => `${at + 1},1.50,x,,y`)
  const text = lines.join('\n')
  const { runtime, state } = await liveWorkbook(new TextEncoder().encode(text), 'rows.csv')
  expect(state().flags.preloadComplete).toBe(false)
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  sheet.getRange('B2').setValue(7)
  sheet.getRange('C11001').setValue('far')
  lines[1] = '2,7,x,,y'
  lines[11_000] = '11001,1.50,far,,y'
  const lazyWorkbookRef = { current: state() }
  const saved = await textRequest(
    { univerRef: { current: runtime }, lazyWorkbookRef, setMessage },
    'csv',
    text,
    () => preloadEntireWorkbook(runtime, lazyWorkbookRef, setMessage),
  )
  expect(saved).toMatchObject({ content: lines.join('\n') })
}, 120_000)

it('an edited file too large to load in full is saved from its own lines', async () => {
  const lines = Array.from({ length: 60_000 }, (_, at) => `${at + 1},1.50,"x",,y`)
  lines[2] = '3,short'
  const text = lines.join('\n')
  const { runtime, state, settle, run } = await liveWorkbook(
    new TextEncoder().encode(text),
    'rows.csv',
  )
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  const fullLoad = vi.fn()
  const save = (format: 'csv' | 'tsv' = 'csv') =>
    textRequest(
      { univerRef: { current: runtime }, lazyWorkbookRef: { current: state() }, setMessage },
      format,
      text,
      fullLoad,
    )
  expect(await save()).toMatchObject({ content: text })
  sheet.getRange('B2').setValue(7)
  sheet.getRange('C2').setValue('a "b", c')
  sheet.getRange('D3').setValue('new')
  sheet.getRange('C55001').setValue('far')
  sheet.getRange('A4').setFontWeight('bold')
  // the grid has not read this one
  sheet.getRange('C55003').setFontWeight('bold')
  sheet.getRange('A5').clearContent()
  const edited = [...lines]
  edited[1] = '2,7,"a ""b"", c",,y'
  edited[2] = '3,short,,new'
  edited[4] = ',1.50,"x",,y'
  edited[55_000] = '55001,1.50,"far",,y'
  expect(await save()).toMatchObject({ fileName: 'rows.csv', content: edited.join('\n') })
  expect(await save('tsv')).toMatchObject({
    content: expect.stringMatching(/^1\t1\.50\tx\t\ty\r\n2\t7\t"a ""b"", c"\t\ty\r\n/),
  })
  // rows and columns put in and taken out
  sheet.insertRowBefore(3)
  await settle()
  edited.splice(3, 0, ',,,,')
  expect(await save()).toMatchObject({ content: edited.join('\n') })
  sheet.deleteRows(20, 3)
  sheet.insertColumnBefore(1)
  sheet.deleteColumn(4)
  await settle()
  sheet.getRange('B1').setValue('put in')
  sheet.getRange('B54999').setValue('far too')
  edited.splice(20, 3)
  const moved = edited.map((line) =>
    line.replace(
      /^([^,]*),((?:"(?:[^"]|"")*"|[^,])*)(,(?:"(?:[^"]|"")*"|[^,]*))?(,[^,]*)?/,
      '$1,,$2$3',
    ),
  )
  // the blank a column leaves at the end of a short row goes
  moved[0] = moved[0]!.replace(',,', ',put in,')
  moved[2] = '3,,short'
  moved[54_998] = moved[54_998]!.replace(',,', ',far too,')
  expect(await save()).toMatchObject({ content: moved.join('\n') })
  // lines put in where some were taken out are blank, those an Undo puts back are the file's
  sheet.deleteRow(30)
  sheet.insertRowBefore(30)
  await settle()
  const blank = [...moved]
  blank[30] = ',,,,'
  expect(await save()).toMatchObject({ content: blank.join('\n') })
  await run('univer.command.undo')
  await run('univer.command.undo')
  await settle()
  expect(await save()).toMatchObject({ content: moved.join('\n') })
  // a formula of cells the grid has, and then one that needs the whole column
  sheet.getRange('F5').setValue({ f: '=A1+A2' })
  sheet.getRange('G5').setValue({ f: '=F5*2' })
  const summed = [...moved]
  summed[4] = `${moved[4]},3,6`
  // no wait: the save has the result by itself
  expect(await save()).toMatchObject({ content: summed.join('\n') })
  sheet.getRange('H1').setValue({ f: '=SUM(A:A)' })
  expect(await save()).toBe(t('appCsvExportTooLarge'))
  sheet.getRange('H1').clearContent()
  // one that fills other cells, of which the edits say nothing
  sheet.getRange('H1').setValue({ f: '=A1:A3*2' })
  expect(await save()).toBe(t('appCsvExportTooLarge'))
  expect(fullLoad).not.toHaveBeenCalled()
}, 120_000)

it('an area filled in a file too large to load in full is saved whole', async () => {
  const lines = Array.from({ length: 60_000 }, (_, at) => `${at + 1},$1.50,"x",y,z`)
  const text = lines.join('\n')
  const { runtime, state } = await liveWorkbook(new TextEncoder().encode(text), 'rows.csv')
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  const sheetId = sheet.getSheetId()
  const fill = (startRow: number, startColumn: number, endColumn: number, value: never) =>
    recordBulkConstantFill(state().editJournal, {
      ...{ sheetId, startRow, endRow: 59_999, startColumn, endColumn, value },
    })
  fill(1, 1, 1, 2 as never)
  fill(2, 2, 3, 'a, b' as never)
  fill(3, 3, 3, null as never)
  sheet.getRange('C4').setValue('over')
  const save = () =>
    textRequest(
      { univerRef: { current: runtime }, lazyWorkbookRef: { current: state() }, setMessage },
      'csv',
      text,
      vi.fn(),
    )
  const filled = lines.map((line, at) => {
    const third = at === 3 ? '"over"' : at > 1 ? '"a, b"' : '"x"'
    const fourth = at > 2 ? '' : at === 2 ? '"a, b"' : 'y'
    return at === 0 ? line : `${at + 1},$2.00,${third},${fourth},z`
  })
  expect(await save()).toMatchObject({ content: filled.join('\n') })
}, 120_000)

it('a file too large to load in full is saved with results, also in formula view', async () => {
  const lines = Array.from({ length: 60_000 }, (_, at) => `${at + 1},x,,,y`)
  const text = lines.join('\n')
  const { runtime, state } = await liveWorkbook(new TextEncoder().encode(text), 'rows.csv')
  const lazyWorkbookRef = { current: state() }
  const view = installFormulaViewInterceptor(runtime, lazyWorkbookRef)
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  const context = { univerRef: { current: runtime }, lazyWorkbookRef, setMessage }
  const save = () => textRequest(context, 'csv', text, vi.fn())
  sheet.getRange('C1').setValue({ f: '=IF(A1=1,"ok","private")' })
  // what two whole lines share is among the rows the grid has
  sheet.getRange('C2').setValue({ f: '=A:A 2:2' })
  sheet.getRange('C3').setValue({ f: '=SUM($A$1:$A$60000 A2:B3)' })
  sheet.getRange('C4').setValue({ f: '=IFERROR(A:A B:B,"none")' })
  lines.splice(0, 4, '1,x,ok,,y', '2,x,2,,y', '3,x,5,,y', '4,x,none,,y')
  state().showFormulaSheets.add(sheet.getSheetId())
  expect(await save()).toMatchObject({ content: lines.join('\n') })
  expect(state().showFormulaSheets.has(sheet.getSheetId())).toBe(true)
  sheet.getRange('C5').setValue({ f: '=SUM(A:A 2:59000)' })
  expect(await save()).toBe(t('appCsvExportTooLarge'))
  view.dispose()
}, 120_000)

it('a file too large to load in full says so, and loads nothing', async () => {
  const file = { sheets: [{ rowCount: 60_000, columnCount: 5 }] }
  const current = { file, flags: {} } as unknown as LazyWorkbookState
  const context = { univerRef: { current: null }, lazyWorkbookRef: { current }, setMessage }
  const fullLoad = vi.fn()
  expect(await textRequest(context, 'csv', undefined, fullLoad)).toBe(t('appCsvExportTooLarge'))
  expect(fullLoad).not.toHaveBeenCalled()
})
