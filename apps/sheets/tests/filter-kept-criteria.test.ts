// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Filters: a criterion of the file the grid has no form for
// (date groups, top 10, colours, icons) stays with its column until the person sets or clears it.
import { ICommandService, sequenceExecute } from '@univerjs/core'
import { getMoveRangeCommandMutations } from '@univerjs/preset-sheets-core'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, afterEach, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { applyFilterCriteria } from '../src/renderer/univer-sync/filters'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

const SHEET = 'xl/worksheets/sheet1.xml'
const DATES =
  '<filterColumn colId="0"><filters><dateGroupItem year="2026" month="5" dateTimeGrouping="month"/></filters></filterColumn>'
const TOP = '<filterColumn colId="2"><top10 val="3" filterVal="81"/></filterColumn>'
const SORT = '<sortState ref="A2:D10"><sortCondition ref="B2:B10"/></sortState>'
const values = (colId: number, value: number) =>
  `<filterColumn colId="${colId}"><filters><filter val="${value}"/></filters></filterColumn>`
const filter = (inside: string) => `<autoFilter ref="A1:D10">${inside}</autoFilter>`

/** The workbook with these rows (as Excel counts them) hidden. */
const hiding = (bytes: Uint8Array, ...rows: number[]) => {
  const files = unzipSync(bytes)
  const xml = strFromU8(files[SHEET]!).replace(/<row r="(\d+)"/g, (tag, row: string) =>
    rows.includes(Number(row)) ? `${tag} hidden="1"` : tag,
  )
  return zipSync({ ...files, [SHEET]: strToU8(xml) })
}
const open = async (inside: string, ...hidden: number[]) => {
  const bytes = hiding(madeWorkbook(filter(inside)), ...hidden)
  f = await editWorkbook(client, bytes, 0, { rows: true })
}
const clearAll = () => f.command('sheet.command.clear-filter-criteria')
const drag = (from: string, to: string) =>
  f.command('sheet.command.move-range', {
    fromRange: f.worksheet.getRange(from).getRange(),
    toRange: f.worksheet.getRange(to).getRange(),
  })
const undo = () => f.command('univer.command.undo')
const only = (column: string, ...shown: number[]) =>
  applyFilterCriteria(f.worksheet, column, { values: shown.map(String) })
const onScreen = () =>
  Array.from({ length: 10 }, (_, row) => row + 1).filter(
    (row) => !f.worksheet.getSheet().getRowVisible(row - 1),
  )
const saved = async () => {
  const { parts } = await f.saved()
  const xml = parts[SHEET]!
  return {
    filter: /<autoFilter\b(?:[^>]*\/>|.*?<\/autoFilter>)/.exec(xml)?.[0],
    hidden: Array.from(xml.matchAll(/<row r="(\d+)"[^>]*hidden="1"/g), ([, row]) => Number(row)),
  }
}

it('a date group, a top 10 and the sort stay when another column is filtered', async () => {
  await open(DATES + TOP + SORT)
  only('B', 21, 31)
  const { filter: xml, hidden } = await saved()
  expect(xml).toBe(
    filter(
      `${DATES}<filterColumn colId="1"><filters><filter val="21"/><filter val="31"/></filters></filterColumn>${TOP}${SORT}`,
    ),
  )
  expect(hidden).toEqual([4, 5, 6, 7, 8, 9, 10])
})

it('the rows a date group hides stay hidden in the file as on the screen', async () => {
  await open(DATES, 2, 3)
  only('B', 21, 41, 51)
  expect((await saved()).hidden).toEqual([2, 3, 6, 7, 8, 9, 10])
})

it('a criterion set on the column of a date group takes its place and shows its rows', async () => {
  await open(DATES, 2, 3)
  only('A', 20)
  expect(await saved()).toEqual({
    filter: filter(values(0, 20)),
    hidden: [3, 4, 5, 6, 7, 8, 9, 10],
  })
  applyFilterCriteria(f.worksheet, 'A', null)
  expect(await saved()).toEqual({ filter: '<autoFilter ref="A1:D10"/>', hidden: [] })
})

it('all criteria cleared are gone with the rows they hid, and Undo brings both back', async () => {
  await open(DATES + TOP + SORT, 3, 4)
  await clearAll()
  expect(onScreen()).toEqual([])
  expect(await saved()).toEqual({ filter: filter(SORT), hidden: [] })
  await undo()
  expect(onScreen()).toEqual([3, 4])
  expect(await saved()).toEqual({ filter: filter(DATES + TOP + SORT), hidden: [3, 4] })
})

it('another column cleared leaves the date group and its rows', async () => {
  await open(DATES + values(1, 21), 3, 4)
  applyFilterCriteria(f.worksheet, 'B', null)
  expect(await saved()).toEqual({ filter: filter(DATES), hidden: [3, 4] })
})

it('a filter taken off goes with all its criteria', async () => {
  await open(DATES, 3, 4)
  f.worksheet.getFilter()!.remove()
  expect(onScreen()).toEqual([])
  expect(await saved()).toMatchObject({ filter: undefined, hidden: [] })
})

it('a filter taken off and set again over the same cells starts without the old criteria', async () => {
  await open(DATES + TOP + SORT, 3, 4)
  f.worksheet.getFilter()!.remove()
  f.worksheet.getRange('A1:D10').createFilter()
  expect(await saved()).toEqual({ filter: filter(SORT), hidden: [] })
})

it('a filter set over other cells starts without the old criteria', async () => {
  await open(DATES + TOP)
  f.worksheet.getFilter()!.remove()
  f.worksheet.getRange('B1:D8').createFilter()
  only('B', 21)
  expect((await saved()).filter).toBe(`<autoFilter ref="B1:D8">${values(0, 21)}</autoFilter>`)
})

it('kept criteria move with their columns', async () => {
  await open(DATES + TOP)
  f.worksheet.insertColumnsBefore(1, 1)
  only('A', 20)
  expect((await saved()).filter).toBe(
    `<autoFilter ref="A1:E10">${values(0, 20)}${TOP.replace('"2"', '"3"')}</autoFilter>`,
  )
})

it('a dragged filter takes them along with the rows they hide, and Undo brings it all back', async () => {
  const COLOUR = '<filterColumn colId="3"><colorFilter dxfId="0"/></filterColumn>'
  const all = DATES + TOP + COLOUR
  await open(all, 3, 4)
  await drag('A1:D10', 'B13:E22')
  const moved = { filter: `<autoFilter ref="B13:E22">${all}</autoFilter>`, hidden: [15, 16] }
  expect(await saved()).toEqual(moved)
  await undo()
  expect(await saved()).toEqual({ filter: filter(all), hidden: [3, 4] })
  await f.command('univer.command.redo')
  expect(await saved()).toEqual(moved)
})

it('a cell dragged inside the filter leaves its criteria, its sort and the rows they hide', async () => {
  await open(TOP + SORT, 3, 4)
  const own = await saved()
  await drag('C5', 'D6')
  expect(await saved()).toEqual(own)
  await undo()
  expect(await saved()).toEqual(own)
})

it('a row hidden by hand stays hidden when a filter is dragged across it', async () => {
  await open(DATES, 3, 4)
  f.worksheet.hideRows(11, 1)
  await drag('A1:D10', 'A15:D24')
  expect((await saved()).hidden).toEqual([12, 17, 18])
})

it('a row hidden by hand stays hidden when its filter is taken off or loses its header', async () => {
  await open(DATES, 3, 4)
  f.worksheet.hideRows(6, 1)
  f.worksheet.getFilter()!.remove()
  expect(await saved()).toEqual({ filter: undefined, hidden: [7] })
  await undo()
  expect(await saved()).toEqual({ filter: filter(DATES), hidden: [3, 4, 7] })
  f.worksheet.deleteRows(0, 1)
  expect(await saved()).toEqual({ filter: undefined, hidden: [6] })
})

it('a row shown keeps showing after its cell was edited or got another number format', async () => {
  await open(DATES + '<filterColumn colId="3"><colorFilter dxfId="0"/></filterColumn>', 3, 4)
  f.worksheet.getRange('D6').setValue(999)
  f.worksheet.getRange('A5:A10').setNumberFormat('0.00')
  only('B', 21, 41, 51, 61)
  expect((await saved()).hidden).toEqual([3, 4, 7, 8, 9, 10])
  applyFilterCriteria(f.worksheet, 'B', null)
  expect((await saved()).hidden).toEqual([3, 4])
})

it('a filter cut and pasted elsewhere hides the same rows there', async () => {
  await open(DATES, 3, 4)
  const ids = { unitId: f.workbook.getId(), subUnitId: 'data' }
  const injector = f.runtime.univer.__getInjector()
  const { redos } = injector.invoke((accessor) =>
    getMoveRangeCommandMutations(accessor, {
      fromRange: f.worksheet.getRange('A1:D10').getRange(),
      toRange: f.worksheet.getRange('A13:D22').getRange(),
      fromUnitId: ids.unitId,
      fromSubUnitId: ids.subUnitId,
      toUnitId: ids.unitId,
      toSubUnitId: ids.subUnitId,
    }),
  )!
  sequenceExecute(redos, injector.get(ICommandService))
  expect((await saved()).hidden).toEqual([15, 16])
})

it('a hidden button of a column stays hidden, filtered or not', async () => {
  await open('<filterColumn colId="0" hiddenButton="1"/><filterColumn colId="1" hiddenButton="1"/>')
  only('B', 21)
  expect((await saved()).filter).toBe(
    filter(
      '<filterColumn colId="0" hiddenButton="1"></filterColumn><filterColumn colId="1" hiddenButton="1"><filters><filter val="21"/></filters></filterColumn>',
    ),
  )
})
