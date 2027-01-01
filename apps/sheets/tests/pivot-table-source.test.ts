// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet-screen.md, A new PivotTable: one over a table reads the table.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { refreshPivotTables, type PivotActionContext } from '../src/renderer/pivot-actions'
import { pivotDefinition, sheetPivots } from '../src/renderer/sheet-pivots'
import { inOneStep } from '../src/renderer/undo-batch'
import { applyAiPivotAdd, applyAiTableAdd, applyAiTableDelete } from '../src/renderer/workbook-ops'
import { madeWorkbook } from './helpers/edit-workbook'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { withTable } from './helpers/table-workbook'

afterEach(closeWorkbooks)
type Book = Awaited<ReturnType<typeof liveWorkbook>>
const CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml'

const type = async (b: Book, row: number, values: number[]) => {
  for (const [column, v] of values.entries())
    await b.run('sheet.command.set-range-values', {
      ...b.at('Data'),
      range: b.sheet('Data').getRange(row, column).getRange(),
      value: { v },
      redoUndoId: `${row},${column}`,
    })
  await b.settle()
}
/** Sum of Amount by Item at G1 of Data. */
const addPivot = (b: Book, sourceRange = 'A1:B10') =>
  inOneStep(b.runtime, b.state(), () =>
    applyAiPivotAdd(b.runtime, b.state(), {
      op: 'add_pivot',
      sheetId: b.at('Data').subUnitId,
      sourceRange,
      targetCell: 'G1',
      rowFields: ['Item'],
      values: [{ field: 'Amount', agg: 'sum' }],
    }),
  )
const refresh = (b: Book) => {
  const none = () => {}
  refreshPivotTables(
    {
      univerRef: { current: b.runtime },
      lazyWorkbookRef: { current: b.state() },
      pivotEditContextRef: { current: null },
      slicers: [],
      setSlicers: none,
      timelines: [],
      setTimelines: none,
      openFieldPicker: none,
      setMessage: none,
      setPendingEdits: none,
      refreshLazyVisuals: none,
    } as PivotActionContext,
    b.at('Data').subUnitId,
  )
}
const source = (b: Book) => {
  const { path } = sheetPivots(b.state(), b.at('Data').subUnitId)[0]!
  return pivotDefinition(b.state(), path)?.sourceRef
}
/** The PivotTable's last row: its label and the total of all amounts. */
const total = (b: Book) => {
  const { outputRef } = sheetPivots(b.state(), b.at('Data').subUnitId)[0]!
  const row = outputRef.split(/\D+/).at(-1)!
  return [b.cell('Data', `G${row}`), b.cell('Data', `H${row}`)]
}
const savedSource = async (b: Book) =>
  /<worksheetSource\b[^>]*>/.exec(strFromU8(unzipSync(await b.save())[CACHE]!))?.[0]
const NAMED = '<worksheetSource name="Sales"/>'

/** The workbook with table Sales and a PivotTable over it, as saved; `from` stands for its source. */
async function saved(from = NAMED): Promise<Uint8Array> {
  const b = await liveWorkbook(withTable())
  addPivot(b)
  const files = unzipSync(await b.save())
  await closeWorkbooks()
  const cache = strFromU8(files[CACHE]!).replace(/<worksheetSource\b[^>]*>/, from)
  return zipSync({ ...files, [CACHE]: strToU8(cache) })
}

it('rows typed under the table of a new PivotTable are in it after Refresh and in the file, and Undo takes them back', async () => {
  const b = await liveWorkbook(withTable())
  addPivot(b)
  expect(total(b)).toEqual(['Grand Total', 549])
  await type(b, 10, [500, 1000])
  expect(source(b)).toBe('A1:B11')
  expect(total(b)).toEqual(['Grand Total', 549])
  refresh(b)
  expect(total(b)).toEqual(['Grand Total', 1549])
  const files = unzipSync(await b.save())
  expect(strFromU8(files[CACHE]!)).toContain(NAMED)
  expect(strFromU8(files['xl/pivotCache/pivotCacheRecords1.xml']!)).toContain('count="10"')
  // the refresh, the entry beside the first one, the growth
  for (let step = 0; step < 3; step++) await b.run('univer.command.undo')
  expect(source(b)).toBe('A1:B10')
  expect(total(b)).toEqual(['Grand Total', 549])
})

it('a PivotTable of a file that names its table is refreshed with the new rows', async () => {
  const b = await liveWorkbook(await saved())
  await type(b, 10, [500, 1000])
  refresh(b)
  expect(total(b)).toEqual(['Grand Total', 1549])
  // a second one starts from the definition of the first
  await type(b, 11, [600, 1])
  refresh(b)
  expect([source(b), ...total(b)]).toEqual(['A1:B12', 'Grand Total', 1550])
  expect(await savedSource(b)).toBe(NAMED)
})

it('one that has the area of a table follows it and names it in the file', async () => {
  const area = '<worksheetSource ref="A1:B10" sheet="Data"/>'
  const b = await liveWorkbook(await saved(area))
  b.sheet('Data').getRange('D20').setValue('note')
  await b.settle()
  expect(await savedSource(b)).toBe(area)
  await type(b, 10, [500, 1000])
  expect(source(b)).toBe('A1:B11')
  refresh(b)
  expect(total(b)).toEqual(['Grand Total', 1549])
  expect(await savedSource(b)).toBe(NAMED)
})

it('a renamed column beside a new one leaves the values to Excel, not blank', async () => {
  const b = await liveWorkbook(withTable())
  addPivot(b)
  // a table takes in only an empty column beside it
  b.sheet('Data').getRange('C1:C10').clearContent()
  await b.settle()
  for (const [cell, header] of [
    ['B1', 'Revenue'],
    ['C1', 'Tax'],
  ]) {
    await b.run('sheet.command.set-range-values', {
      ...b.at('Data'),
      range: b.sheet('Data').getRange(cell!).getRange(),
      value: { v: header },
      redoUndoId: cell,
    })
    await b.settle()
  }
  expect(source(b)).toBe('A1:C10')
  const files = unzipSync(await b.save())
  expect(strFromU8(files[CACHE]!)).toContain('refreshOnLoad="1"')
  expect(strFromU8(files['xl/pivotCache/pivotCacheRecords1.xml']!)).toContain('count="0"')
})

it('a part of a table stays the source it was', async () => {
  const b = await liveWorkbook(withTable())
  addPivot(b, 'A1:B9')
  await type(b, 10, [500, 1000])
  expect(source(b)).toBe('A1:B9')
  expect(await savedSource(b)).toBe('<worksheetSource ref="A1:B9" sheet="Data"/>')
})

it('a table deleted again leaves its area', async () => {
  const b = await liveWorkbook(madeWorkbook())
  b.sheet('Data')
    .getRange('A1:B1')
    .setValues([['Item', 'Amount']])
  const table = { sheetId: b.at('Data').subUnitId, name: 'Sales' }
  applyAiTableAdd(b.runtime, b.state(), { op: 'add_table', ...table, range: 'A1:B10' })
  await b.settle()
  addPivot(b)
  await type(b, 10, [500, 1000])
  expect(source(b)).toBe('A1:B11')
  applyAiTableDelete(b.runtime, b.state(), { sheetId: table.sheetId, tableName: 'Sales' })
  await b.settle()
  expect(source(b)).toBe('A1:B11')
  expect(await savedSource(b)).toBe('<worksheetSource ref="A1:B11" sheet="Data"/>')
})
