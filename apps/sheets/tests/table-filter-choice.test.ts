// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, The filter of a file's table: a choice made in the
// panel of a table's own button, through the App's gates and its save.
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import { ICommandService } from '@univerjs/core'
import { TableManager } from '@univerjs/preset-sheets-table'
import { SmartToggleSheetsFilterCommand } from '@univerjs/sheets-filter'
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

it('Ctrl+Shift+L over cells that reach beyond a table is refused, and on the table it is saved', async () => {
  f = await editWorkbook(client, madeWorkbook())
  applyAiTableAdd(f.runtime, f.state, { op: 'add_table', sheetId: 'data', range: 'A1:B10' })
  const toasts: string[] = []
  setToastEmitter(({ text }) => toasts.push(text))
  // the grid's interface registers it
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  commands.registerCommand(SmartToggleSheetsFilterCommand)
  const toggleOver = async (address: string) => {
    f.workbook.setActiveSheet(f.worksheet)
    f.worksheet.setActiveRange(f.worksheet.getRange(address))
    await f.command('sheet.command.smart-toggle-filter')
  }
  await toggleOver('A1:D10')
  expect(f.worksheet.getFilter()).toBeNull()
  expect(toasts).toEqual([t('appAutoFilterCreateFailed')])
  await toggleOver('A1:B10')
  expect(f.worksheet.getFilter()).not.toBeNull()
  expect(toasts).toHaveLength(1)
  const { parts } = await f.saved()
  const table = Object.keys(parts).find((name) => name.startsWith('xl/tables/'))!
  expect(parts[table]).toContain('<autoFilter ref="A1:B10"')
  expect(parts['xl/worksheets/sheet1.xml']).not.toContain('<autoFilter')
})
