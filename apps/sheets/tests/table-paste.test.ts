// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Moved blocks: a table cut and pasted.
import { afterAll, expect, it } from 'vitest'
import { TableManager } from '@univerjs/preset-sheets-table'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { refuseTablePaste, TABLE_ON_TABLE } from '../src/renderer/line-moves'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { sheetClipboard } from './helpers/sheet-clipboard'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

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
