// SPDX-License-Identifier: Apache-2.0
// A table and the sheet auto-filter never overlap, and a rolled-back plan drops the
// table it added (docs/spec/sheets-agent.md, Edits and undo): the save refuses a table
// over the sheet auto-filter, so either used to leave the workbook unsaveable.
import { afterEach, expect, it } from 'vitest'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table'
import '@univerjs/sheets-table/facade'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})
function setup() {
  const f = workbookFixture(true, false, undefined, (univer) => {
    univer.registerPlugin(UniverSheetsFilterPlugin)
    univer.registerPlugin(UniverSheetsTablePlugin)
  })
  fixtures.push(f)
  const sheet = f.workbook.getSheetBySheetId('data')!
  sheet.getRange('A1:C4').setValues([
    ['Name', 'Region', 'Sales'],
    ['a', 'West', 1],
    ['b', 'East', 2],
    ['c', 'West', 3],
  ])
  return { f, sheet }
}
const run = (operations: Record<string, unknown>[]) => ({ summary: 'Edit', operations })
const table = { op: 'addTable', sheetId: 'data', range: 'A1:C4', name: 'Sales' }

const move = {
  op: 'moveRange',
  sourceSheetId: 'data',
  sheetId: 'total',
  source: 'A1:C4',
  target: 'A2',
}

it('A batch can move the cells of a table it deleted', async () => {
  const { f, sheet } = setup()
  await f.begin()
  await f.execute(run([table]))
  const remove = { op: 'deleteTable', sheetId: 'data', tableName: 'Sales' }
  const result = value(await f.execute(run([remove, move])))
  expect(result.isError, result.output).not.toBe(true)
  expect(sheet.getRange('A1').getValue()).toBeNull()
  expect(f.workbook.getSheetBySheetId('total')!.getRange('A2').getValue()).toBe('Name')
  await f.end()
})

it('A batch cannot move the header of a table it just added', async () => {
  const { f, sheet } = setup()
  await f.begin()
  expect(value(await f.execute(run([table, move]))).output).toMatch(/Sales.*copyRange/)
  expect(sheet.getRange('A1').getValue()).toBe('Name')
  expect(f.state.editJournal.tableAdds).toEqual([])
  await f.execute(run([table, { ...move, source: 'A2:C4' }]))
  expect(f.workbook.getSheetBySheetId('total')!.getRange('A2').getValue()).toBe('a')
  expect(value(await f.execute(run([move]))).output).toMatch(/Sales.*copyRange/)
  await f.end()
})

it('a failed plan drops the table it added, so the name and range are free again', async () => {
  const { f, sheet } = setup()
  sheet.getRange('A1:C4').createFilter()
  await f.begin()
  const failed = value(
    await f.execute(
      run([
        { op: 'clearFilter', sheetId: 'data' },
        table,
        { op: 'setFilterCriteria', sheetId: 'data', column: 'Z', values: ['West'] },
      ]),
    ),
  )
  expect(failed.isError).toBe(true)
  expect(failed.output).toContain('the workbook is UNCHANGED')
  expect(f.state.editJournal.tableAdds).toEqual([])
  expect(sheet.getFilter()).toBeTruthy()
  // the same table after clearing the filter applies
  const retried = value(await f.execute(run([{ op: 'clearFilter', sheetId: 'data' }, table])))
  expect(retried.isError).not.toBe(true)
  expect(f.state.editJournal.tableAdds.map((entry) => entry.name)).toEqual(['Sales'])
  await f.end()
})

it('undoing addTable drops the table from the save', async () => {
  const { f } = setup()
  await f.begin()
  expect(value(await f.execute(run([table]))).isError).not.toBe(true)
  expect(f.state.editJournal.tableAdds).toHaveLength(1)
  await f.end()
  expect(await f.undo()).toBe('undone')
  expect(f.state.editJournal.tableAdds).toEqual([])
})

it('addTable over the sheet auto-filter is refused with the workbook unchanged', async () => {
  const { f, sheet } = setup()
  sheet.getRange('A1:C4').createFilter()
  await f.begin()
  const result = value(
    await f.execute(
      run([table, { op: 'setFilterCriteria', sheetId: 'data', column: 'B', values: ['West'] }]),
    ),
  )
  expect(result.isError).toBe(true)
  expect(result.output).toMatch(/auto-filter/)
  expect(f.state.editJournal.tableAdds).toEqual([])
  expect(sheet.getFilter()?.getColumnFilterCriteria(1) ?? null).toBeNull()
  await f.end()
})

it("setFilter in a table sets the table's filter, and beyond it is refused", async () => {
  const { f, sheet } = setup()
  await f.begin()
  const beyond = value(
    await f.execute(run([table, { op: 'setFilter', sheetId: 'data', range: 'A1:D4' }])),
  )
  expect(beyond.isError).toBe(true)
  expect(beyond.output).toMatch(/table/)
  expect(f.state.editJournal.tableAdds).toEqual([])
  expect(sheet.getFilter()).toBeNull()
  const set = value(
    await f.execute(
      run([
        table,
        { op: 'setFilter', sheetId: 'data', range: 'A1:C4' },
        { op: 'setFilterCriteria', sheetId: 'data', column: 'B', values: ['West'] },
      ]),
    ),
  )
  expect(set.isError).not.toBe(true)
  expect(sheet.getSheet().getRowVisible(2)).toBe(false)
  expect(sheet.getSheet().getRowVisible(1)).toBe(true)
  await f.end()
})
