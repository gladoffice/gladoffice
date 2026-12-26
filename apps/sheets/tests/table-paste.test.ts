// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Moved blocks: a table cut and pasted.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { TableManager } from '@univerjs/preset-sheets-table'
import { ISheetClipboardService, PREDEFINED_HOOK_NAME_PASTE } from '@univerjs/sheets-ui'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { installCellClipboard } from '../src/renderer/clipboard-tsv'
import { refuseTablePaste, TABLE_ON_TABLE } from '../src/renderer/line-moves'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { sheetClipboard } from './helpers/sheet-clipboard'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

it('Paste and Paste Special skip picture cells and explain once', async ({ onTestFinished }) => {
  const bytes = readFileSync(join(__dirname, '../../../fixtures/sheets/22-images-shapes.xlsx'))
  const f = await editWorkbook(client, bytes, 1)
  onTestFinished(f.dispose)
  const injector = f.runtime.univer.__getInjector()
  const sheet = f.worksheet
  const write = vi.fn(async () => {})
  const clipboard = sheetClipboard(injector, () => sheet.getSheet(), write)
  injector.add([ISheetClipboardService, { useValue: clipboard as never }])
  installCellClipboard(f.runtime, f.refs.lazyWorkbookRef, f.ribbon.setMessage)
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

it('is refused at once where another table stands, a copy and another place are not', async () => {
  const f = await editWorkbook(client, madeWorkbook())
  const injector = f.runtime.univer.__getInjector()
  const clipboard = sheetClipboard(injector, () => f.worksheet.getSheet())
  injector.add([ISheetClipboardService, { useValue: clipboard as never }])
  const messages: string[] = []
  refuseTablePaste(f.runtime, { current: f.state }, (text) => messages.push(text))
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
  const paste = async (from: string, to: string, how: 'cut' | 'copy' = 'cut') => {
    f.worksheet.getRange(from).activate()
    await clipboard[how]!()
    f.worksheet.getRange(to).activate()
    const cache = clipboard.copyContentCache!() as { getLastCopyId(): string }
    return clipboard.pasteByCopyId!(cache.getLastCopyId())
  }
  expect(tables()).toEqual([
    [0, 0],
    [0, 5],
  ])
  expect(await paste('F1:F2', 'A2')).toBe(false)
  expect(messages).toEqual([TABLE_ON_TABLE])
  expect(f.worksheet.getRange('F2').getValue()).toBe('North')
  await paste('F1:F2', 'A12', 'copy')
  await paste('F1:F2', 'C12')
  expect(messages).toHaveLength(1)
  expect(tables()).toEqual([
    [0, 0],
    [11, 2],
  ])
  f.dispose()
})
