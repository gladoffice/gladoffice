// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Filters: a criterion of the file the grid has no form for
// (date groups, top 10, colours, icons) stays with its column until the person sets or clears it,
// and hides a row only when its own test says no to the cell. Column A holds 20 to 100: January 20
// to April 9, 1900.
import { CellValueType, ICommandService, sequenceExecute } from '@univerjs/core'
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
/** February 1900: rows 4 to 6 */
const DATES =
  '<filterColumn colId="0"><filters><dateGroupItem year="1900" month="2" dateTimeGrouping="month"/></filters></filterColumn>'
const NOT_FEBRUARY = [2, 3, 7, 8, 9, 10]
/** the four lowest, 22 to 52: rows 2 to 5 */
const LOW = '<filterColumn colId="2"><top10 top="0" val="4" filterVal="52"/></filterColumn>'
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
  await open(DATES + LOW + SORT, 6, ...NOT_FEBRUARY)
  only('B', 31, 51)
  const { filter: xml, hidden } = await saved()
  expect(xml).toBe(
    filter(
      `${DATES}<filterColumn colId="1"><filters><filter val="31"/><filter val="51"/></filters></filterColumn>${LOW}${SORT}`,
    ),
  )
  expect(hidden).toEqual([2, 3, 4, 6, 7, 8, 9, 10])
})

it('the rows a date group hides stay hidden in the file as on the screen', async () => {
  await open(DATES, ...NOT_FEBRUARY)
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
  await open(DATES + LOW + SORT, 6, ...NOT_FEBRUARY)
  await clearAll()
  expect(onScreen()).toEqual([])
  expect(await saved()).toEqual({ filter: filter(SORT), hidden: [] })
  await undo()
  const hidden = [2, 3, 6, 7, 8, 9, 10]
  expect(onScreen()).toEqual(hidden)
  expect(await saved()).toEqual({ filter: filter(DATES + LOW + SORT), hidden })
})

it('another column cleared leaves the date group and its rows', async () => {
  await open(DATES + values(1, 51), 4, 6, ...NOT_FEBRUARY)
  only('B', 51, 61, 71)
  expect(onScreen()).toEqual([2, 3, 4, 7, 8, 9, 10])
  applyFilterCriteria(f.worksheet, 'B', null)
  expect(await saved()).toEqual({ filter: filter(DATES), hidden: NOT_FEBRUARY })
})

it('a filter taken off goes with all its criteria', async () => {
  await open(DATES, 3, 4)
  f.worksheet.getFilter()!.remove()
  expect(onScreen()).toEqual([])
  expect(await saved()).toMatchObject({ filter: undefined, hidden: [] })
})

it('a filter taken off and set again over the same cells starts without the old criteria', async () => {
  await open(DATES + LOW + SORT, 3, 4)
  f.worksheet.getFilter()!.remove()
  f.worksheet.getRange('A1:D10').createFilter()
  expect(await saved()).toEqual({ filter: filter(SORT), hidden: [] })
})

it('a filter set over other cells starts without the old criteria', async () => {
  await open(DATES + LOW)
  f.worksheet.getFilter()!.remove()
  f.worksheet.getRange('B1:D8').createFilter()
  only('B', 21)
  expect((await saved()).filter).toBe(`<autoFilter ref="B1:D8">${values(0, 21)}</autoFilter>`)
})

it('kept criteria move with their columns', async () => {
  await open(DATES + LOW)
  f.worksheet.insertColumnsBefore(1, 1)
  only('A', 20)
  expect((await saved()).filter).toBe(
    `<autoFilter ref="A1:E10">${values(0, 20)}${LOW.replace('"2"', '"3"')}</autoFilter>`,
  )
})

it('a dragged filter takes them along with the rows they hide, and Undo brings it all back', async () => {
  const COLOUR = '<filterColumn colId="3"><colorFilter dxfId="0"/></filterColumn>'
  const all = DATES + LOW + COLOUR
  await open(all, 6, ...NOT_FEBRUARY)
  await drag('A1:D10', 'B13:E22')
  const moved = {
    filter: `<autoFilter ref="B13:E22">${all}</autoFilter>`,
    hidden: [14, 15, 18, 19, 20, 21, 22],
  }
  expect(await saved()).toEqual(moved)
  await undo()
  expect(await saved()).toEqual({ filter: filter(all), hidden: [2, 3, 6, 7, 8, 9, 10] })
  await f.command('univer.command.redo')
  expect(await saved()).toEqual(moved)
})

it('a dragged filter keeps its sort mark and its hidden buttons, also after a row inserted above', async () => {
  const button = '<filterColumn colId="1" hiddenButton="1"></filterColumn>'
  const at = (ref: string, rows: string, by: string) =>
    `<autoFilter ref="${ref}">${button}${LOW}<sortState ref="${rows}"><sortCondition ref="${by}"/></sortState></autoFilter>`
  await open('<filterColumn colId="1" hiddenButton="1"/>' + LOW + SORT, 6, 7, 8, 9, 10)
  await drag('A1:D10', 'B13:E22')
  expect((await saved()).filter).toBe(at('B13:E22', 'B14:E22', 'C14:C22'))
  f.worksheet.insertRowsBefore(0, 1)
  expect((await saved()).filter).toBe(at('B14:E23', 'B15:E23', 'C15:C23'))
})

it('a cell dragged inside the filter leaves its criteria, its sort and the rows they hide', async () => {
  await open(LOW + SORT, 3, 4)
  const own = await saved()
  await drag('C5', 'D6')
  expect(await saved()).toEqual(own)
  await undo()
  expect(await saved()).toEqual(own)
})

it('a row hidden by hand stays hidden when a filter is dragged across it', async () => {
  await open(DATES, ...NOT_FEBRUARY)
  f.worksheet.hideRows(11, 1)
  await drag('A1:D10', 'A15:D24')
  expect((await saved()).hidden).toEqual([12, 16, 17, 21, 22, 23, 24])
})

it('a row hidden by hand stays hidden when its filter is taken off or loses its header', async () => {
  await open(DATES, ...NOT_FEBRUARY)
  f.worksheet.hideRows(4, 1)
  f.worksheet.getFilter()!.remove()
  expect(await saved()).toEqual({ filter: undefined, hidden: [5] })
  await undo()
  expect(await saved()).toEqual({ filter: filter(DATES), hidden: [2, 3, 5, 7, 8, 9, 10] })
  f.worksheet.deleteRows(0, 1)
  expect(await saved()).toEqual({ filter: undefined, hidden: [4] })
})

it('a cell changed while another column hides its row is asked again, its number format is not', async () => {
  await open(DATES, ...NOT_FEBRUARY)
  only('B', 51)
  f.worksheet.getRange('A4').setValue(100)
  f.worksheet.getRange('A7').setValue(45)
  f.worksheet.getRange('A5:A10').setNumberFormat('0.00')
  applyFilterCriteria(f.worksheet, 'B', null)
  expect((await saved()).hidden).toEqual([2, 3, 4, 8, 9, 10])
})

it('rows of a colour, icon or unknown criterion show once a filter changes, and it stays in the file', async () => {
  const others =
    '<filterColumn colId="0"><colorFilter dxfId="0"/></filterColumn><filterColumn colId="2"><iconFilter iconSet="3Arrows" iconId="1"/></filterColumn><filterColumn colId="3"><extLst><ext uri="{1}"/></extLst></filterColumn>'
  await open(others, 3, 4)
  expect(onScreen()).toEqual([3, 4])
  only('B', 21, 31, 41)
  const { filter: xml, hidden } = await saved()
  expect(hidden).toEqual([5, 6, 7, 8, 9, 10])
  expect(xml).toBe(
    filter(
      others.replace(
        '<filterColumn colId="2">',
        (next) =>
          `<filterColumn colId="1"><filters><filter val="21"/><filter val="31"/><filter val="41"/></filters></filterColumn>${next}`,
      ),
    ),
  )
})

it.each([
  ['colour', '<colorFilter dxfId="0"/>'],
  ['icon', '<iconFilter iconSet="3Arrows" iconId="1"/>'],
  ['not understood', '<extLst><ext uri="{1}"/></extLst>'],
])(
  'a %s criterion replaced or cleared is saved as the file wrote it after Undo',
  async (_name, criterion) => {
    const own = `<filterColumn colId="0">${criterion}</filterColumn>`
    await open(own + LOW + SORT, 3, 4)
    const file = { filter: filter(own + LOW + SORT), hidden: [3, 4] }
    only('A', 20)
    const replaced = await saved()
    expect(replaced.filter).toBe(filter(values(0, 20) + LOW + SORT))
    await undo()
    expect(await saved()).toEqual(file)
    await f.command('univer.command.redo')
    expect(await saved()).toEqual(replaced)
    await undo()
    applyFilterCriteria(f.worksheet, 'A', null)
    expect((await saved()).filter).toBe(filter(LOW + SORT))
    await undo()
    expect(await saved()).toEqual(file)
    expect(onScreen()).toEqual([3, 4])
    f.worksheet.deleteRows(0, 1)
    expect(onScreen()).toEqual([])
    expect(await saved()).toMatchObject({ filter: undefined, hidden: [] })
    await undo()
    expect(onScreen()).toEqual([3, 4])
    expect(await saved()).toEqual(file)
  },
)

const group = (parts: string) => `<filters><dateGroupItem ${parts}/></filters>`
it.each([
  ['a top 10', '<top10 val="3" filterVal="80"/>', [8, 9, 10]],
  ['above average', '<dynamicFilter type="aboveAverage" val="60"/>', [7, 8, 9, 10]],
  ['below average', '<dynamicFilter type="belowAverage" val="60"/>', [2, 3, 4, 5]],
  ['a span of days', '<dynamicFilter type="thisWeek" val="40" maxVal="60"/>', [4, 5]],
  ['a month', '<dynamicFilter type="M4"/>', [10]],
  ['a quarter', '<dynamicFilter type="Q1"/>', [2, 3, 4, 5, 6, 7, 8, 9]],
  [
    'two groups',
    "<filters><dateGroupItem year='1900' month='4'/><dateGroupItem year='1900' month='1' day='30'/></filters>",
    [3, 10],
  ],
  [
    'an average the file does not hold',
    '<dynamicFilter type="aboveAverage"/>',
    [2, 3, 4, 5, 6, 7, 8, 9, 10],
  ],
])('%s of the file asks each cell', async (_name, criterion, shown) => {
  await open(`<filterColumn colId="0">${criterion}</filterColumn>`)
  await f.command('sheet.command.re-calc-filter')
  expect(onScreen()).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10].filter((row) => !shown.includes(row)))
})

it('a date group reads times, blanks, texts and numbers as Excel does', async () => {
  const listed = '<filter val="1.50"/><filter val="n/a"/>'
  const day = 'year="1900" month="2" day="9"'
  await open(
    `<filterColumn colId="0">${group(day).replace('<filters>', () => `<filters blank="1">${listed}`)}</filterColumn>`,
  )
  const text = { v: '1900-02-09', t: CellValueType.STRING }
  const column = [40.75, 41, 1.5, 15, 'n/a', text, 39.999]
  column.forEach((value, at) => f.worksheet.getRange(at + 1, 0).setValue(value))
  f.worksheet.getRange('A2:A8').setNumberFormat('yyyy-mm-dd')
  f.worksheet.getRange('A9').clearContent()
  await f.command('sheet.command.re-calc-filter')
  expect(onScreen()).toEqual([3, 5, 7, 8, 10])
  f.dispose()
  await open(`<filterColumn colId="0">${group(`${day} hour="18"`)}</filterColumn>`)
  f.worksheet.getRange('A3').setValue(40.75)
  await f.command('sheet.command.re-calc-filter')
  expect(onScreen()).toEqual([2, 4, 5, 6, 7, 8, 9, 10])
})

it('a list in the notation of another country and a text condition ask each cell', async () => {
  const listed = (...vals: string[]) => vals.map((val) => `<filter val="${val}"/>`).join('')
  const words = (rest: string) => `<customFilters ${rest}</customFilters>`
  await open(
    `<filterColumn colId="0"><filters>${listed('0,33', '10 000,00', '1.234,50')}</filters></filterColumn>` +
      `<filterColumn colId="1">${words('and="1"><customFilter operator="greaterThan" val="Apple"/><customFilter operator="lessThanOrEqual" val="pear"/>')}</filterColumn>` +
      `<filterColumn colId="2"><filters>${listed('2,50')}<dateGroupItem year="1900" month="2"/></filters></filterColumn>`,
  )
  const columns = [
    [0.333, 10000, 1234.5, 33, 0.33, 0.33, 0.33, 0.33, 0.33],
    ['Banana', 'PEAR', 'apples', 'Banana', 'Apple', 'Zebra', 5, 'fig', 'fig'],
    [40, 2.5, 41, 40, 40, 40, 40, 25, 42],
  ]
  columns.forEach((values, column) =>
    values.forEach((value, at) => f.worksheet.getRange(at + 1, column).setValue(value)),
  )
  f.worksheet.getRange('A2:A10').setNumberFormat('#,##0.00')
  await f.command('sheet.command.re-calc-filter')
  expect(onScreen()).toEqual([5, 6, 7, 8, 9])
})

it('a date group counts from 1904 in a workbook that does', async () => {
  const files = unzipSync(
    madeWorkbook(
      filter(`<filterColumn colId="0">${group('year="1904" month="2"')}</filterColumn>`),
    ),
  )
  const book = strFromU8(files['xl/workbook.xml']!)
  files['xl/workbook.xml'] = strToU8(
    book.replace('<sheets>', () => '<workbookPr date1904="1"/><sheets>'),
  )
  f = await editWorkbook(client, zipSync(files), 0, { rows: true })
  await f.command('sheet.command.re-calc-filter')
  expect(onScreen()).toEqual([2, 3, 6, 7, 8, 9, 10])
})

it('a filter cut and pasted elsewhere hides the same rows there', async () => {
  await open(DATES, ...NOT_FEBRUARY)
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
  expect((await saved()).hidden).toEqual([14, 15, 19, 20, 21, 22])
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
