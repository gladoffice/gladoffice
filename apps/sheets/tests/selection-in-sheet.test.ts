// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Selection past the edge.
import { merge } from 'rxjs'
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
import { ICommandService, RANGE_TYPE } from '@univerjs/core'
import {
  getPrimaryForRange,
  SetSelectionsOperation,
  SheetsSelectionsService,
} from '@univerjs/sheets'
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

it('the selection of a sheet that is not shown is brought back too, and it stays so', async () => {
  const last = f.worksheet.getSheet().getColumnCount() - 1
  f.worksheet.insertColumns(1, 1)
  await settle()
  selectLine('row', 2)
  f.workbook.setActiveSheet(f.sheet('total'))
  await settle()
  const selected: unknown[] = []
  const listener = f.runtime.univer
    .__getInjector()
    .get(ICommandService)
    .onCommandExecuted(({ id, params }) => {
      if (id === SetSelectionsOperation.id) selected.push(params)
    })
  await undo()
  listener.dispose()
  expect(f.worksheet.getSheet().getColumnCount()).toBe(last + 1)
  // the App shows the sheet that this operation selects cells of
  expect(selected).toEqual([])
  expect(f.workbook.getActiveSheet().getSheetId()).toBe('total')
  f.workbook.setActiveSheet(f.worksheet)
  expect(active().endColumn).toBe(last)
})

it('a merged cell at the edge stays selected whole after Undo', async () => {
  const last = f.worksheet.getSheet().getColumnCount() - 1
  f.worksheet.getRange(0, last - 1, 1, 2).merge()
  f.worksheet.getRange(0, last - 1).setValue('label')
  f.worksheet.insertColumns(1, 1)
  await settle()
  const merged = { startRow: 0, endRow: 0, startColumn: last, endColumn: last + 1 }
  const sheet = f.worksheet.getSheet()
  selections().setSelections(f.workbook.getId(), 'data', [
    { range: merged, primary: getPrimaryForRange(merged, sheet), style: null },
  ])
  await undo()
  const back = { startRow: 0, endRow: 0, startColumn: last - 1, endColumn: last }
  expect(active()).toMatchObject(back)
  expect(selections().getCurrentLastSelection()!.primary).toMatchObject({
    ...back,
    actualColumn: last - 1,
    isMerged: true,
  })
  await f.command('sheet.command.clear-selection-content')
  expect(sheet.getCellRaw(0, last - 1)?.v ?? null).toBeNull()
})

it.each(['column', 'row'] as const)(
  'the formula bar follows the active cell after deleting a %s and undoing',
  async (axis) => {
    f.worksheet.getRange('A1:B2').setValues([
      ['Old', 'Right'],
      ['Below', 'End'],
    ])
    const service = selections()
    let shown: unknown
    // The three selection streams Univer's editor reads in _initSelectionChangeListener.
    const sub = merge(
      service.selectionMoveEnd$,
      service.selectionSet$,
      service.selectionMoveStart$,
    ).subscribe((items) => {
      const primary = items?.at(-1)?.primary
      if (primary) shown = f.worksheet.getRange(primary.actualRow, primary.actualColumn).getValue()
    })
    selectLine(axis, 0)
    expect(shown).toBe('Old')
    if (axis === 'column') f.worksheet.deleteColumns(0, 1)
    else f.worksheet.deleteRows(0, 1)
    await settle()
    expect(shown).toBe(axis === 'column' ? 'Right' : 'Below')
    await undo()
    expect(shown).toBe('Old')
    sub.unsubscribe()
  },
)
