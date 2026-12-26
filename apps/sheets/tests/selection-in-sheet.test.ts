// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Selection past the edge.
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
import { RANGE_TYPE } from '@univerjs/core'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { installSelectionBounds } from '../src/renderer/selection-wrap-fix'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { settle } from './ribbon-ops-harness'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

let f: Awaited<ReturnType<typeof editWorkbook>>
let installed: { dispose(): void }
beforeEach(async () => {
  f = await editWorkbook(client, madeWorkbook())
  installed = installSelectionBounds(f.runtime)
})
afterEach(() => {
  installed.dispose()
  f.dispose()
})

const selections = () => f.runtime.univer.__getInjector().get(SheetsSelectionsService)
/** Selects a whole row or column, as a click on its header does. */
const selectLine = (axis: 'row' | 'column', index: number) => {
  const sheet = f.worksheet.getSheet()
  const [rows, columns] = [sheet.getRowCount(), sheet.getColumnCount()]
  const range =
    axis === 'row'
      ? { startRow: index, endRow: index, startColumn: 0, endColumn: columns - 1 }
      : { startRow: 0, endRow: rows - 1, startColumn: index, endColumn: index }
  const { startRow, startColumn } = range
  const cell = { startRow, startColumn, endRow: startRow, endColumn: startColumn }
  selections().setSelections(f.workbook.getId(), 'data', [
    {
      range: { ...range, rangeType: axis === 'row' ? RANGE_TYPE.ROW : RANGE_TYPE.COLUMN },
      primary: {
        ...cell,
        actualRow: startRow,
        actualColumn: startColumn,
        isMerged: false,
        isMergedMainCell: false,
      },
      style: null,
    },
  ])
}
const undo = async () => {
  await f.runtime.univerAPI.executeCommand('univer.command.undo')
  await settle()
}
const active = () => f.runtime.univerAPI.getActiveWorkbook()!.getActiveRange()!.getRange()

it('a whole row selected after an inserted column stays in the sheet after Undo', async () => {
  const last = f.worksheet.getSheet().getColumnCount() - 1
  f.worksheet.insertColumns(1, 1)
  await settle()
  selectLine('row', 2)
  expect(active().endColumn).toBe(last + 1)
  await undo()
  expect(active()).toMatchObject({ startRow: 2, endRow: 2, startColumn: 0, endColumn: last })
})

it('a whole column selected after an inserted row stays in the sheet after Undo', async () => {
  const last = f.worksheet.getSheet().getRowCount() - 1
  f.worksheet.insertRows(1, 1)
  await settle()
  selectLine('column', 1)
  await undo()
  expect(active()).toMatchObject({ startRow: 0, endRow: last, startColumn: 1, endColumn: 1 })
})

it('a selected line that Undo takes away gives way to the last one, its active cell too', async () => {
  const last = f.worksheet.getSheet().getColumnCount() - 1
  f.worksheet.insertColumns(1, 1)
  await settle()
  selectLine('column', last + 1)
  await undo()
  expect(active()).toMatchObject({ startColumn: last, endColumn: last })
  expect(selections().getCurrentLastSelection()!.primary).toMatchObject({
    actualColumn: last,
    startColumn: last,
    endColumn: last,
  })
})

it('the selection of a sheet that is not shown is brought back too', async () => {
  const last = f.worksheet.getSheet().getColumnCount() - 1
  f.worksheet.insertColumns(1, 1)
  await settle()
  selectLine('row', 2)
  f.workbook.setActiveSheet(f.sheet('total'))
  f.worksheet.deleteColumns(1, 1)
  await settle()
  f.workbook.setActiveSheet(f.worksheet)
  expect(active().endColumn).toBe(last)
})
