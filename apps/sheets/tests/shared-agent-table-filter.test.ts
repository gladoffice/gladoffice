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
  sheet
    .getRange('A1:C4')
    .setValues([
      ['Name', 'Region', 'Sales'],
      ['a', 'West', 1],
      ['b', 'East', 2],
      ['c', 'West', 3],
    ])
  return { f, sheet }
}
const run = (operations: Record<string, unknown>[]) => ({ summary: 'Edit', operations })
const table = { op: 'add_table', sheetId: 'data', range: 'A1:C4', name: 'Sales' }

it('a failed plan drops the table it added, so the name and range are free again', async () => {
  const { f, sheet } = setup()
  sheet.getRange('A1:C4').createFilter()
  await f.begin()
  const failed = value(
    await f.execute(
      run([
        { op: 'clear_filter', sheetId: 'data' },
        table,
        { op: 'set_filter_criteria', sheetId: 'data', column: 'B', values: ['West'] },
      ]),
    ),
  )
  expect(failed.isError).toBe(true)
  expect(failed.output).toContain('the workbook is UNCHANGED')
  expect(f.state.editJournal.tableAdds).toEqual([])
  expect(sheet.getFilter()).toBeTruthy()
  // the same table after clearing the filter applies
  const retried = value(
    await f.execute(run([{ op: 'clear_filter', sheetId: 'data' }, table])),
  )
  expect(retried.isError).not.toBe(true)
  expect(f.state.editJournal.tableAdds.map((entry) => entry.name)).toEqual(['Sales'])
  await f.end()
})

it('undoing add_table drops the table from the save', async () => {
  const { f } = setup()
  await f.begin()
  expect(value(await f.execute(run([table]))).isError).not.toBe(true)
  expect(f.state.editJournal.tableAdds).toHaveLength(1)
  await f.end()
  expect(await f.undo()).toBe('undone')
  expect(f.state.editJournal.tableAdds).toEqual([])
})

it('add_table over the sheet auto-filter is refused with the workbook unchanged', async () => {
  const { f, sheet } = setup()
  sheet.getRange('A1:C4').createFilter()
  await f.begin()
  const result = value(
    await f.execute(
      run([
        table,
        { op: 'set_filter_criteria', sheetId: 'data', column: 'B', values: ['West'] },
      ]),
    ),
  )
  expect(result.isError).toBe(true)
  expect(result.output).toMatch(/auto-filter/)
  expect(f.state.editJournal.tableAdds).toEqual([])
  expect(sheet.getFilter()?.getColumnFilterCriteria(1) ?? null).toBeNull()
  await f.end()
})

it("set_filter over a table and criteria on a table's filter are refused", async () => {
  const { f, sheet } = setup()
  await f.begin()
  const filterOver = value(
    await f.execute(run([table, { op: 'set_filter', sheetId: 'data', range: 'A1:C4' }])),
  )
  expect(filterOver.isError).toBe(true)
  expect(filterOver.output).toMatch(/table/)
  expect(f.state.editJournal.tableAdds).toEqual([])
  expect(sheet.getFilter()).toBeNull()
  value(await f.execute(run([table])))
  const criteria = value(
    await f.execute(
      run([{ op: 'set_filter_criteria', sheetId: 'data', column: 'B', values: ['West'] }]),
    ),
  )
  expect(criteria.isError).toBe(true)
  expect(criteria.output).toMatch(/table "Sales"/)
  await f.end()
})
