// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Moved blocks: a table cut and pasted.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { TableManager } from '@univerjs/preset-sheets-table'
import type { FRange } from '@univerjs/sheets/facade'
import { ISheetClipboardService, PREDEFINED_HOOK_NAME_PASTE } from '@univerjs/sheets-ui'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { cellImagesNow } from '../src/renderer/workbook-visuals/cell-images-now'
import { installCellClipboard } from '../src/renderer/clipboard-tsv'
import { refuseTablePaste, TABLE_ON_TABLE } from '../src/renderer/line-moves'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { trickyBook } from './helpers/formula-book'
import { InProcessWorker } from './helpers/in-process-worker'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { withTable } from './helpers/table-workbook'
import { sheetClipboard } from './helpers/sheet-clipboard'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

async function pictureSheet() {
  const bytes = readFileSync(resolve(__dirname, '../../../fixtures/sheets/22-images-shapes.xlsx'))
  const f = await editWorkbook(client, bytes, 1)
  const injector = f.runtime.univer.__getInjector()
  const sheet = f.worksheet
  const write = vi.fn(async () => {})
  const clipboard = sheetClipboard(injector, () => sheet.getSheet(), write)
  injector.add([ISheetClipboardService, { useValue: clipboard as never }])
  installCellClipboard(f.runtime, f.refs.lazyWorkbookRef, f.ribbon.setMessage)
  return { f, sheet, write, clipboard, injector }
}

const refusal =
  'This moves values only and would lose the images placed in cells. Select a range without them.'

it('Fill Down refuses the whole row when it would replace a picture', async ({
  onTestFinished,
}) => {
  const { f, sheet } = await pictureSheet()
  onTestFinished(f.dispose)
  sheet.getRange('A1:B2').activate()
  await f.command('sheet.command.copy-down')
  expect(sheet.getRange('A2').getValue()).toBe('Logo')
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  expect(f.messages).toEqual([refusal])
})

it('Fill skips pictures and their destinations and explains once', async ({ onTestFinished }) => {
  const { f, sheet } = await pictureSheet()
  onTestFinished(f.dispose)
  sheet.getRange('A2:B2').activate()
  await f.command('sheet.command.copy-right')
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  const notice = 'Pictures in cells are not copied. Use Cut and paste to move them.'
  sheet.getRange('B5').setValue(42)
  sheet.getRange('A2:B5').activate()
  await f.command('sheet.command.copy-down')
  expect(sheet.getRange('A5:B5').getValues()).toEqual([['Logo', 42]])
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  expect(f.messages).toEqual([refusal, notice])
})

it('Fill upwards from cells with pictures is refused', async ({ onTestFinished }) => {
  const { f, sheet } = await pictureSheet()
  onTestFinished(f.dispose)
  sheet.getRange('B1:B2').setValues([['keep'], ['old']])
  sheet.getRange('B5').setValue('label')
  await f.command('sheet.command.auto-fill', {
    sourceRange: sheet.getRange('B3:B5').getRange(),
    targetRange: sheet.getRange('B1:B5').getRange(),
    applyType: 'COPY',
  })
  expect(sheet.getRange('B1:B2').getValues()).toEqual([['keep'], ['old']])
  expect(cellImagesNow(f.state, 'data')).toHaveLength(2)
  expect(f.messages).toEqual(['Pictures in cells are not copied. Use Cut and paste to move them.'])
})

it('Fill upwards shifts relative references', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(trickyBook({ H4: { f: 'A4' }, H5: { f: 'A5' } }))
  await b.run('sheet.command.auto-fill', {
    sourceRange: parseRange('H4:H5'),
    targetRange: parseRange('H1:H5'),
    applyType: 'COPY',
  })
  expect(b.sheet('Ledger').getRange('H1:H3').getFormulas()).toEqual([['=A1'], ['=A2'], ['=A3']])
})

it('Copy Cells after Series upwards repeats the original values', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const b = await liveWorkbook(trickyBook({ I5: 5, I6: 6 }))
  await b.run('sheet.command.auto-fill', {
    sourceRange: parseRange('I5:I6'),
    targetRange: parseRange('I1:I6'),
    applyType: 'SERIES',
  })
  await b.run('sheet.command.refill', { type: 'COPY' })
  expect(b.sheet('Ledger').getRange('I1:I4').getValues()).toEqual([[5], [6], [5], [6]])
})

it('Paste Special after Cut refuses to replace a picture', async ({ onTestFinished }) => {
  const { f, sheet } = await pictureSheet()
  onTestFinished(f.dispose)
  const paste = pasting(f.runtime, f.state, f.messages)
  const from = sheet.getRange('C1').setFormula('=1+2')
  await paste(from, sheet.getRange('B2'), 'cut', PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE)
  await paste(from, sheet.getRange('B3'), 'cut', PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMULA)
  expect(from.getFormula()).toBe('=1+2')
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  expect(f.messages).toEqual([refusal, refusal])
})

it('a paste from another workbook refuses to replace a picture', async ({ onTestFinished }) => {
  const { f, sheet, clipboard } = await pictureSheet()
  onTestFinished(f.dispose)
  sheet.getRange('A2').activate()
  await clipboard.legacyPaste!('<table><tr><td>new</td><td>3</td></tr></table>', '')
  expect(sheet.getRange('A2').getValue()).toBe('Logo')
  expect(cellImagesNow(f.state, 'data')).toHaveLength(3)
  expect(f.messages).toEqual([refusal])
})

it('Paste and Paste Special skip picture cells and explain once', async ({ onTestFinished }) => {
  const { f, sheet, write, clipboard, injector } = await pictureSheet()
  onTestFinished(f.dispose)
  sheet.getRange('B6').setValue(42)
  sheet.getRange('A2:B2').activate()
  await clipboard.copy!()
  expect(write).toHaveBeenCalledWith('Logo\t', expect.stringContaining('Logo'))
  const id = injector.get(ISheetClipboardService).copyContentCache().getLastCopyId()
  sheet.getRange('A6').activate()
  await clipboard.pasteByCopyId!(id)
  expect(sheet.getRange('A6:B6').getValues()).toEqual([['Logo', 42]])
  expect(f.messages).toEqual(['Pictures in cells are not copied. Use Cut and paste to move them.'])
  await f.command('univer.command.undo')
  expect(sheet.getRange('A6:B6').getValues()).toEqual([[null, 42]])
  sheet.getRange('B7').setValue('keep')
  sheet.getRange('B2').setValue('changed after copy')
  sheet.getRange('A6:B7').activate()
  await clipboard.pasteByCopyId!(id, PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE)
  expect(sheet.getRange('A6:B7').getValues()).toEqual([
    ['Logo', 42],
    ['Logo', 'keep'],
  ])
  expect(f.messages).toHaveLength(2)
})

function pasting(runtime: UniverRuntime, state: LazyWorkbookState, messages: string[]) {
  const injector = runtime.univer.__getInjector()
  const book = runtime.univerAPI.getActiveWorkbook()!
  if (!injector.has(ISheetClipboardService)) {
    const made = sheetClipboard(injector, () => book.getActiveSheet().getSheet())
    injector.add([ISheetClipboardService, { useValue: made as never }])
  }
  const clipboard = injector.get(ISheetClipboardService)
  refuseTablePaste(runtime, { current: state }, (text) => messages.push(text))
  return async (from: FRange, to: FRange, how: 'cut' | 'copy' = 'cut', type?: string) => {
    from.activate()
    await clipboard[how]()
    to.activate()
    return clipboard.pasteByCopyId(clipboard.copyContentCache().getLastCopyId()!, type)
  }
}

it('is refused at once where another table stands, a copy and another place are not', async () => {
  const f = await editWorkbook(client, madeWorkbook())
  const injector = f.runtime.univer.__getInjector()
  const paste = pasting(f.runtime, f.state, f.messages)
  for (const [cell, value] of [
    ['A1', 'Item'],
    ['F1', 'Region'],
    ['F2', 'North'],
  ] as const)
    f.worksheet.getRange(cell).setValue(value)
  await f.runOps([
    { op: 'add_table', sheetId: 'data', range: 'A1:A3', name: 'Items' },
    { op: 'add_table', sheetId: 'data', range: 'F1:F2', name: 'Regions' },
  ] as never)
  const tables = () =>
    injector
      .get(TableManager)
      .getTablesBySubunitId(f.workbook.getId(), 'data')
      .map((table) => table.getRange())
      .map(({ startRow, startColumn }) => [startRow, startColumn])
  const regions = f.worksheet.getRange('F1:F2')
  expect(tables()).toEqual([
    [0, 0],
    [0, 5],
  ])
  expect(await paste(regions, f.worksheet.getRange('A2'))).toBe(false)
  expect(f.messages.at(-1)).toBe(TABLE_ON_TABLE)
  expect(await paste(regions, f.sheet('total').getRange('B2'))).toBe(false)
  expect(f.messages.at(-1)).toContain('Use Copy')
  const before = f.messages.length
  expect(f.worksheet.getRange('F2').getValue()).toBe('North')
  await paste(regions, f.worksheet.getRange('A12'), 'copy')
  await paste(regions, f.worksheet.getRange('C12'))
  expect(f.messages).toHaveLength(before)
  expect(tables()).toEqual([
    [0, 0],
    [11, 2],
  ])
  f.dispose()
})

it('Cut across sheets warns and preserves bytes even with the last row filtered', async () => {
  const first = await editWorkbook(client, withTable())
  await first.runOps([
    { op: 'set_filter_criteria', sheetId: 'data', tableName: 'Sales', column: 'A', values: ['20'] },
  ])
  const { bytes } = await first.saved()
  first.dispose()
  const f = await editWorkbook(client, bytes, 0, { rows: true })
  const paste = pasting(f.runtime, f.state, f.messages)
  expect(f.worksheet.getSheet().getRowFiltered(9)).toBe(true)
  expect(await paste(f.worksheet.getRange('A1:B10'), f.sheet('total').getRange('A1'))).toBe(false)
  expect(f.messages.at(-1)).toBe(
    "Sheets can't move this table to another sheet. Use Copy to keep the original table.",
  )
  expect(f.worksheet.getRange('A1').getValue()).toBe('Item')
  expect(f.sheet('total').getRange('A1').getValue()).toBeNull()
  expect((await f.saved()).bytes).toEqual(bytes)
  f.dispose()
})

it('Paste Special copies a cut header across sheets without moving it', async () => {
  const f = await editWorkbook(client, withTable())
  const paste = pasting(f.runtime, f.state, f.messages)
  const from = f.worksheet.getRange('A1')
  const to = f.sheet('total').getRange('C1')
  from.setFontWeight('bold')
  await paste(from, to, 'cut', PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE)
  expect(to.getValue()).toBe('Item')
  await paste(from, to, 'cut', PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMAT)
  expect(to.getCellStyleData()?.bl).toBe(1)
  expect(from.getValue()).toBe('Item')
  f.dispose()
})

it('a table on a duplicated sheet can be copied across sheets but not cut', async () => {
  const f = await editWorkbook(client, withTable())
  const paste = pasting(f.runtime, f.state, f.messages)
  await f.runOps([{ op: 'duplicate_sheet', sheetId: 'data', name: 'Copy' }])
  const from = f.workbook.getSheetByName('Copy')!.getRange('A1:B10')
  const to = f.sheet('total').getRange('C1')
  expect(await paste(from, to)).toBe(false)
  expect(f.messages.at(-1)).toContain('Use Copy')
  expect(await paste(from, to, 'copy')).toBe(true)
  expect(to.getValue()).toBe('Item')
  f.dispose()
})

it('Undoing a formula paste leaves no destination edits', async ({ onTestFinished }) => {
  onTestFinished(closeWorkbooks)
  const bytes = new Uint8Array(
    readFileSync(resolve(__dirname, '../../../fixtures/sheets/17-tables.xlsx')),
  )
  const b = await liveWorkbook(bytes)
  const paste = pasting(b.runtime, b.state(), b.messages)
  const to = b.sheet('Staff').getRange('J3')
  expect(await paste(b.sheet('Sales').getRange('G2:H3'), to)).toBe(true)
  expect(to.getFormula()).toContain('SalesTbl')
  await b.run('univer.command.undo')
  expect(b.edits()).toEqual([])
  expect(await b.save()).toEqual(bytes)
})
