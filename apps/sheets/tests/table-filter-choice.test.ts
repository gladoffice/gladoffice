// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, The filter of a file's table: a choice made in the
// panel of a table's own button, through the App's gates and its save.
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import { CommandType, ICommandService } from '@univerjs/core'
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

it("the button of a table opens the panel of the grid's filter, which is then the table's", async () => {
  f = await editWorkbook(client, madeWorkbook())
  applyAiTableAdd(f.runtime, f.state, { op: 'add_table', sheetId: 'data', range: 'A1:B10' })
  // the grid's interface registers them
  const opened: unknown[] = []
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  for (const id of ['sheet.operation.open-table-filter-panel', 'sheet.operation.open-filter-panel'])
    commands.registerCommand({
      id,
      type: CommandType.OPERATION,
      handler: (_, params) => opened.push([id, params]) > 0,
    })
  await f.command('sheet.operation.open-table-filter-panel', { row: 0, col: 1, tableId: 'x' })
  expect(opened).toEqual([
    ['sheet.operation.open-filter-panel', expect.objectContaining({ subUnitId: 'data', col: 1 })],
  ])
  expect(f.worksheet.getFilter()?.getRange().getA1Notation()).toBe('A1:B10')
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
  // the table had its filter once the selection was in it, and keeps it
  expect(toasts.slice(1)).toEqual([t('appTableFilterNoEdit')])
  await f.command('sheet.command.set-filter-criteria', {
    col: 0,
    criteria: { colId: 0, filters: { filters: ['20'] } },
  })
  const { parts } = await f.saved()
  const table = Object.keys(parts).find((name) => name.startsWith('xl/tables/'))!
  expect(parts[table]).toContain('<autoFilter ref="A1:B10"')
  expect(parts['xl/worksheets/sheet1.xml']).not.toContain('<autoFilter')
})
