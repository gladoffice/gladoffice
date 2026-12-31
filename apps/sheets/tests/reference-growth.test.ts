// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { applyAiTableAdd, applyAiTableRowAdd } from '../src/renderer/workbook-ops'
import { recordCellsMoved } from '../src/renderer/range-move'
import { ruleMutations } from '../src/renderer/line-moves'
import { univerDefinedNames } from '../src/renderer/univer-sync/names-notes'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { SHEET, withTable } from './helpers/table-workbook'
import { madeWorkbook } from './helpers/edit-workbook'

afterEach(closeWorkbooks)
type Book = Awaited<ReturnType<typeof liveWorkbook>>
const OTHER = 'xl/worksheets/sheet2.xml'

const type = (b: Book, address: string, value: object) =>
  b.run('sheet.command.set-range-values', {
    ...b.at('Data'),
    range: b.sheet('Data').getRange(address).getRange(),
    value,
    redoUndoId: address,
  })
const parts = async (b: Book) => {
  const files = unzipSync(await b.save())
  return (name: string) => strFromU8(files[name]!)
}
const edit = (bytes: Uint8Array, name: string, change: (xml: string) => string) => {
  const files = unzipSync(bytes)
  files[name] = strToU8(change(strFromU8(files[name]!)))
  return zipSync(files)
}
const formula = (b: Book, sheet: string, address: string) =>
  b.sheet(sheet).getRange(address).getFormula()

/** Table Sales over A1:B10, read by its cells on both sheets, by a name and by a rule. */
const read = () => {
  const cf =
    '<conditionalFormatting sqref="D2:D3"><cfRule type="expression" dxfId="0" priority="1"><formula>D2=MAX($B$2:$B$10)</formula></cfRule></conditionalFormatting>'
  const book = withTable(cf, '<definedName name="Amounts">Data!$B$2:$B$10</definedName>')
  const own = edit(book, SHEET, (xml) =>
    xml
      .replace('<c r="C2"><v>22</v></c>', '<c r="C2"><f>SUM(B2:B10)</f><v>549</v></c>')
      .replace('<c r="C3"><v>32</v></c>', '<c r="C3"><f>SUM(B2:B9)</f><v>448</v></c>'),
  )
  return edit(own, OTHER, (xml) =>
    xml.replace('<c r="A1"><v>10</v></c>', '<c r="A1"><f>SUM(Data!B$2:B$10)</f><v>549</v></c>'),
  )
}
const name = (b: Book) => univerDefinedNames(b.runtime)[0]!.getFormulaOrRefString()

it('typing under a table takes references to its whole column along, with Undo and in the file', async () => {
  const b = await liveWorkbook(read())
  const series = [{ name: 'Amount', valuesRef: 'Data!$B$2:$B$10', values: [], categories: [] }]
  b.state().file.visuals.push({
    id: 'chart',
    sheetId: b.at('Other').subUnitId,
    kind: 'chart',
    chart: { chartTypes: ['barChart'], series },
  } as never)
  const plotted = () => b.state().file.visuals.at(-1)!.chart!.series[0]!.valuesRef
  await type(b, 'B11', { v: 1000 })
  await type(b, 'B12', { v: 1 })
  await b.settle()
  const now = () => [
    formula(b, 'Data', 'C2'),
    formula(b, 'Data', 'C3'),
    formula(b, 'Other', 'A1'),
    name(b).replace(/^=/, ''),
    plotted(),
  ]
  const grown = (row: number) => [
    `=SUM(B2:B${row})`,
    '=SUM(B2:B9)',
    `=SUM(Data!B$2:B$${row})`,
    `Data!$B$2:$B$${row}`,
    `Data!$B$2:$B$${row}`,
  ]
  expect(now()).toEqual(grown(12))
  expect(b.cell('Data', 'C2')).toBe('=SUM(B2:B12) → 1550')
  await b.run('univer.command.undo')
  expect(now()).toEqual(grown(11))
  await b.run('univer.command.redo')
  await b.settle()
  expect(now()).toEqual(grown(12))
  expect(b.state().editJournal.cells.get(b.at('Other').subUnitId)?.size ?? 0).toBe(0)

  b.state().file.visuals.pop()
  const file = await parts(b)
  expect(file(SHEET)).toContain('<f>SUM(B2:B12)</f>')
  expect(file(SHEET)).toContain('<f>SUM(B2:B9)</f>')
  expect(file(SHEET)).toContain('D2=MAX($B$2:$B$12)')
  expect(file(OTHER)).toContain('<f>SUM(Data!B$2:B$12)</f>')
  expect(file('xl/workbook.xml')).toContain('Data!$B$2:$B$12<')
})

it('lines inserted before and after a growth, and a renamed sheet, leave the file as the grid', async () => {
  const b = await liveWorkbook(read())
  b.sheet('Data').insertRowsBefore(0, 1)
  await type(b, 'B12', { v: 1000 })
  b.sheet('Data').insertRowsBefore(3, 2)
  await type(b, 'B15', { v: 1 })
  b.sheet('Data').setName('Sold')
  b.sheet('Sold').deleteRows(5, 1)
  await b.settle()
  expect(formula(b, 'Other', 'A1')).toBe('=SUM(Sold!B$3:B$14)')
  const file = await parts(b)
  expect(file(OTHER)).toContain('<f>SUM(Sold!B$3:B$14)</f>')
  expect(file('xl/workbook.xml')).toContain('Sold!$B$3:$B$14<')
  expect(file(SHEET)).toContain('<f>SUM(B3:B14)</f>')
  expect(file('xl/tables/table1.xml')).toContain('ref="A2:B14"')
})

it('a formula of the file that loads after a growth follows its Undo and Redo', async () => {
  const b = await liveWorkbook(withTable())
  b.state().flags.preloadComplete = false
  await type(b, 'B11', { v: 1000 })
  // as moved-file-state.ts hands it over: grown already
  const cellValue = { 4: { 1: { f: '=SUM(Data!B2:B11)' } } }
  await b.run('sheet.mutation.set-range-values', { ...b.at('Other'), cellValue })
  await b.run('univer.command.undo')
  expect(formula(b, 'Other', 'B5')).toBe('=SUM(Data!B2:B10)')
  await b.run('univer.command.redo')
  expect(formula(b, 'Other', 'B5')).toBe('=SUM(Data!B2:B11)')
})

it('the Undo of a growth keeps a formula that was as long, also after a rename and its Undo', async () => {
  const b = await liveWorkbook(withTable())
  await type(b, 'D5', { f: "=SUM('Data'!B2:B11)" })
  await type(b, 'B11', { v: 1000 })
  b.sheet('Data').setName('Sold')
  await b.run('univer.command.undo')
  await b.run('univer.command.undo')
  await b.settle()
  expect(formula(b, 'Data', 'D5')).toMatch(/B2:B11/)
  expect((await parts(b))(SHEET)).toMatch(/<f>SUM\((&apos;|')?Data(&apos;|')?!B2:B11\)<\/f>/)
})

it('the charts read all rows of the column again, also after an Undo', async () => {
  const b = await liveWorkbook(withTable())
  const area = { startRow: 1, endRow: 9, startColumn: 0, endColumn: 1 }
  const op = { kind: 'grow', area, headers: 1, rows: [2] } as const
  const { subUnitId, unitId } = b.at('Data')
  const moved = (undo: boolean) =>
    recordCellsMoved(b.runtime, b.state(), { unitId, subUnitId, op, undo })
  expect(moved(false)).toEqual([[subUnitId, { ...area, endRow: 11 }]])
  expect(moved(true)).toEqual([[subUnitId, { ...area, endRow: 11 }]])
})

it('a formula written in the session grows, and comes back as it was', async () => {
  const b = await liveWorkbook(withTable())
  await type(b, 'D5', { f: '=AVERAGE(B1:B10)' })
  await type(b, 'A11', { v: 7 })
  expect(formula(b, 'Data', 'D5')).toBe('=AVERAGE(B1:B11)')
  const file = await parts(b)
  expect(file(SHEET)).toContain('<f>AVERAGE(B1:B11)</f>')
  await b.run('univer.command.undo')
  expect(formula(b, 'Data', 'D5')).toBe('=AVERAGE(B1:B10)')
  await b.run('univer.command.undo')
  await b.settle()
  expect((await parts(b))(SHEET)).toContain('<f>AVERAGE(B1:B10)</f>')
})

it('a calculated column that reads its whole column has one formula in all rows', async () => {
  const book = edit(withTable(), 'xl/tables/table1.xml', (xml) =>
    xml.replace(
      'name="Amount"/>',
      'name="Amount"><calculatedColumnFormula>A2/SUM(A$2:A$10)</calculatedColumnFormula></tableColumn>',
    ),
  )
  const b = await liveWorkbook(
    edit(book, SHEET, (xml) =>
      xml.replace(/<c r="B(\d+)"><v>\d+<\/v><\/c>/g, (cell, row: string) =>
        row === '1' ? cell : `<c r="B${row}"><f>A${row}/SUM(A$2:A$10)</f><v>1</v></c>`,
      ),
    ),
  )
  await type(b, 'A11', { v: 110 })
  expect(formula(b, 'Data', 'B2')).toBe('=A2/SUM(A$2:A$11)')
  expect(formula(b, 'Data', 'B11')).toBe('=A11/SUM(A$2:A$11)')
  const file = await parts(b)
  expect(file('xl/tables/table1.xml')).toContain('>A2/SUM(A$2:A$11)<')
  expect(file(SHEET)).toContain('<f>A11/SUM(A$2:A$11)</f>')
})

it('a table that gets a column or an inserted row in its middle is no growth of its rows', async () => {
  const b = await liveWorkbook(
    edit(read(), SHEET, (xml) =>
      xml.replace(/<c r="C1">.*?<\/c>|<c r="C\d+"><v>\d+<\/v><\/c>/g, ''),
    ),
  )
  b.sheet('Data').insertRowsBefore(4, 1)
  await b.settle()
  expect(formula(b, 'Other', 'A1')).toBe('=SUM(Data!B$2:B$11)')
})

it('the assistant’s addTableRow at the end takes them along too', async () => {
  const b = await liveWorkbook(madeWorkbook())
  await type(b, 'F1', { f: '=SUM(B2:B10)' })
  const { subUnitId: sheetId } = b.at('Data')
  applyAiTableAdd(b.runtime, b.state(), {
    op: 'add_table',
    sheetId,
    name: 'Sales',
    range: 'A1:B10',
  })
  await b.settle()
  const add = (row?: number) =>
    applyAiTableRowAdd(
      b.runtime,
      b.state(),
      { op: 'add_table_row', sheetId, tableName: 'Sales', count: 2, ...(row ? { row } : {}) },
      ruleMutations,
    )
  add()
  expect(formula(b, 'Data', 'F1')).toBe('=SUM(B2:B12)')
  await b.run('univer.command.undo')
  expect(formula(b, 'Data', 'F1')).toBe('=SUM(B2:B10)')
  await b.run('univer.command.redo')
  add(1)
  await b.settle()
  expect(formula(b, 'Data', 'F1')).toBe('=SUM(B4:B14)')
  expect((await parts(b))(SHEET)).toContain('<f>SUM(B4:B14)</f>')
})
