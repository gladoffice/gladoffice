// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, The filter of a file's table: a choice made in the
// panel of a table's own button, through the App's gates and its save.
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import { TableManager } from '@univerjs/preset-sheets-table'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { afterAll, afterEach, expect, it } from 'vitest'
import { t } from '../src/renderer/i18n/locale'
import { applyAiTableAdd } from '../src/renderer/workbook-ops'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => {
  setToastEmitter(null)
  f.dispose()
})

it('a choice in the button of a table that no save writes is refused where it is made', async () => {
  f = await editWorkbook(client, madeWorkbook())
  applyAiTableAdd(f.runtime, f.state, { op: 'add_table', sheetId: 'data', range: 'A1:B10' })
  const unitId = f.workbook.getId()
  const [table] = f.runtime.univer
    .__getInjector()
    .get(TableManager)
    .getTablesBySubunitId(unitId, 'data')
  const toasts: string[] = []
  setToastEmitter(({ text }) => toasts.push(text))
  // what the panel's Confirm runs
  await f.command('sheet.command.set-table-filter', {
    tableId: table!.getId(),
    column: 0,
    tableFilter: { filterType: 'manual', values: ['20'] },
  })
  expect(table!.getTableFilterColumn(0)).toBeUndefined()
  expect(f.worksheet.getSheet().getRowVisible(4)).toBe(true)
  expect(toasts).toEqual([t('appTableFilterNoEdit')])
})
