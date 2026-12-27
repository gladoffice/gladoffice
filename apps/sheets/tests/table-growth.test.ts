// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import { refuseTablePaste } from '../src/renderer/line-moves'
import { applyAiTableAdd } from '../src/renderer/workbook-ops'
import { tablesOn } from '../src/renderer/table-references'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { SHEET, tablePart, withTable, withTables } from './helpers/table-workbook'
import { madeWorkbook } from './helpers/edit-workbook'

afterEach(closeWorkbooks)
type Book = Awaited<ReturnType<typeof liveWorkbook>>
const type = (b: Book, address: string, value: object, sheet = 'Data') =>
  b.run('sheet.command.set-range-values', {
    ...b.at(sheet),
    range: b.sheet(sheet).getRange(address).getRange(),
    value,
    redoUndoId: address,
  })
const end = (b: Book) => tablesOn(b.state(), b.at('Data').subUnitId)[0]!.area!.endRow
const xml = async (b: Book) => strFromU8(unzipSync(await b.save())[tablePart(0)]!)

it.each(['insert', 'type'])('%s inherits table column formats and validation', async (action) => {
  const b = await liveWorkbook(
    withTable(
      '<dataValidations count="1"><dataValidation type="whole" operator="greaterThan" sqref="A2:A10"><formula1>0</formula1></dataValidation></dataValidations>',
    ),
  )
  const sheet = b.sheet('Data')
  sheet.getRange('B2:B10').setNumberFormat('0.00')
  await b.settle()
  if (action === 'type') await type(b, 'A11', { v: 7 })
  else sheet.insertRowsBefore(2, 1)
  await b.settle()
  const row = action === 'type' ? 11 : 3
  expect.soft(sheet.getRange(`B${row}`).getNumberFormat()).toBe('0.00')
  expect.soft(sheet.getRange(`A${row}`).getDataValidation()).toBeTruthy()
  await b.run('univer.command.undo')
  expect(sheet.getRange('A11').getDataValidation()).toBeFalsy()
  await b.run('univer.command.redo')
  await b.settle()
  const saved = strFromU8(unzipSync(await b.save())[SHEET]!)
  expect(saved).toMatch(/sqref="A2:A11"/)
  expect(saved).toMatch(new RegExp(`<c r="B${row}"[^>]* s="[1-9]`))
})

it('typing grows a table and Undo keeps the entry', async () => {
  const files = unzipSync(withTable())
  files[tablePart(0)] = strToU8(
    strFromU8(files[tablePart(0)]!).replace(
      'name="Amount"/>',
      'name="Amount"><calculatedColumnFormula>A2*2</calculatedColumnFormula></tableColumn>',
    ),
  )
  files[SHEET] = strToU8(strFromU8(files[SHEET]!).replace('<v>101</v>', '<f>A10*2</f><v>200</v>'))
  const b = await liveWorkbook(zipSync(files))
  b.sheet('Data').getRange('G1').setValue({ f: '=SUM(Sales[Item])' })
  await b.settle()
  expect(b.cell('Data', 'G1')).toBe('=SUM(Sales[Item]) → 540')
  await type(b, 'A11', { v: 7 })
  await b.settle()
  expect(end(b)).toBe(10)
  expect(b.cell('Data', 'G1')).toBe('=SUM(Sales[Item]) → 547')
  expect(b.cell('Data', 'B11')).toBe('=A11*2 → 14')
  await b.run('univer.command.undo')
  expect([end(b), b.cell('Data', 'A11'), b.cell('Data', 'B11')]).toEqual([9, 7, null])
  await b.run('univer.command.undo')
  expect(b.cell('Data', 'A11')).toBeNull()
  await b.run('univer.command.redo')
  await b.run('univer.command.redo')
  await b.settle()
  expect(b.cell('Data', 'B11')).toBe('=A11*2 → 14')
  expect(await xml(b)).toMatch(/<table .*ref="A1:B11".*<autoFilter ref="A1:B11"/)
})
it('a session table takes a header and names the next column', async () => {
  const b = await liveWorkbook(madeWorkbook())
  b.sheet('Data')
    .getRange('F1:G2')
    .setValues([
      ['Item', 'Column1'],
      [1, 2],
    ])
  applyAiTableAdd(b.runtime, b.state(), {
    op: 'add_table',
    sheetId: b.at('Data').subUnitId,
    name: 'Sales',
    range: 'F1:G2',
  })
  await b.settle()
  await type(b, 'H1', { v: 'Cost' })
  await type(b, 'I2', { f: '=F2*2' })
  expect(b.cell('Data', 'I1')).toBe('Column2')
  await type(b, 'F3', { v: 4 })
  expect(b.sheet('Data').getRange('I3').getFormula()).toBe('=F3*2')
  expect(await xml(b)).toMatch(/ref="F1:I3".*name="Cost".*name="Column2"/)
})
it('paste grows by two rows', async () => {
  const files = unzipSync(withTable())
  files[tablePart(0)] = strToU8(
    strFromU8(files[tablePart(0)]!).replace(
      '</table>',
      '<tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/></table>',
    ),
  )
  const b = await liveWorkbook(zipSync(files))
  refuseTablePaste(b.runtime, { current: b.state() }, (text) => b.messages.push(text))
  b.sheet('Data').getRange('A11').activate()
  await b.clipboard.legacyPaste!('<table><tr><td>12</td></tr><tr><td>13</td></tr></table>', '')
  expect(b.cell('Data', 'A12')).toBe(13)
  const fill = (a1: string) => b.sheet('Data').getRange(a1).getCellStyleData()?.bg?.rgb
  expect(fill('A12')).toMatch(/^#/)
  expect(fill('A12')).toBe(fill('A2'))
  expect(await xml(b)).toContain('ref="A1:B12"')
})
it('totals and occupied edges stop growth', async () => {
  const files = unzipSync(withTable())
  files[tablePart(0)] = strToU8(
    strFromU8(files[tablePart(0)]!)
      .replace('totalsRowShown="0"', 'totalsRowCount="1"')
      .replace('<autoFilter ref="A1:B10"', '<autoFilter ref="A1:B9"'),
  )
  const b = await liveWorkbook(zipSync(files))
  await type(b, 'A11', { v: 1 })
  expect(end(b)).toBe(9)
  const other = await liveWorkbook(withTables(['A1:B10', 'B11:C13']))
  await type(other, 'A11', { v: 1 })
  expect(end(other)).toBe(9)
})

it('file columns grow only across empty cells', async () => {
  const files = unzipSync(
    withTable('<mergeCells count="1"><mergeCell ref="B11:C11"/></mergeCells>'),
  )
  files[SHEET] = strToU8(strFromU8(files[SHEET]!).replace(/<c r="C[0-9]+">.*?<\/c>/g, ''))
  files[SHEET] = strToU8(
    strFromU8(files[SHEET]!)
      .replace('<sheetData>', '<dimension ref="A1:D11"/><sheetData>')
      .replace('</sheetData>', '<row r="11"><c r="B11"/><c r="D11"><v>5</v></c></row></sheetData>'),
  )
  const b = await liveWorkbook(zipSync(files))
  expect(b.sheet('Data').getSheet().getMergedCell(10, 1)).toBeTruthy()
  await type(b, 'A11', { v: 4 })
  expect(end(b)).toBe(9)
  b.sheet('Data').getRange('C2').setValue(12)
  const last = () => tablesOn(b.state(), b.at('Data').subUnitId)[0]!.area!.endColumn
  expect(last()).toBe(1)
  await type(b, 'C1', { v: 'Cost' })
  expect(last()).toBe(1)
  b.sheet('Data').getRange('C1:C2').clear()
  await type(b, 'C1', { v: 'Cost' })
  expect(last()).toBe(2)
  expect(await xml(b)).toMatch(/ref="A1:C10".*name="Cost"/)
})

async function check(b: Book, want: string, steps: number) {
  await b.settle()
  const ref = () => areaText(tablesOn(b.state(), b.at('Data').subUnitId)[0]!.area!)
  const saved = await xml(b)
  expect([ref(), /<table [^>]*ref="([^"]*)"/.exec(saved)![1]]).toEqual([want, want])
  for (let i = 0; i < steps; i++) await b.run('univer.command.undo')
  expect(ref()).toBe('A1:B10')
  return saved
}

const ins = (b: Book, at: number) => b.sheet('Data').insertRows(at, 1)
const del = (b: Book, at: number) => b.sheet('Data').deleteRows(at, 1)
it.each([
  ['delete the grown row', (b: Book) => del(b, 10), 'A1:B10'],
  ['insert above the grown row', (b: Book) => ins(b, 10), 'A1:B12'],
  ['insert in the middle', (b: Book) => ins(b, 4), 'A1:B12'],
  ['delete in the middle', (b: Book) => del(b, 4), 'A1:B10'],
])('%s', async (_, step, want) => {
  const b = await liveWorkbook(withTable())
  await type(b, 'A11', { v: 7 })
  await step(b)

  await check(b, want, 3)
})

async function growColumn() {
  const files = unzipSync(withTable())
  files[SHEET] = strToU8(strFromU8(files[SHEET]!).replace(/<c r="C[0-9]+">.*?<\/c>/g, ''))
  const b = await liveWorkbook(zipSync(files))
  await type(b, 'C2', { f: '=B2*2' })
  expect(b.cell('Data', 'C1')).toBe('Column1')
  return b
}
it('delete the grown column', async () => {
  const b = await growColumn()
  b.sheet('Data').deleteColumns(2, 1)
  expect(await check(b, 'A1:B10', 3)).not.toContain('name="Column1"')
})
it('rename the grown column', async () => {
  const b = await growColumn()
  await type(b, 'C1', { v: 'Cost' })
  expect(await check(b, 'A1:C10', 3)).toContain('name="Cost"')
})
it('grow before and after an insert above', async () => {
  const b = await liveWorkbook(withTable())
  await type(b, 'A11', { v: 7 })
  ins(b, 0)
  await b.settle()
  await type(b, 'A13', { v: 8 })
  await check(b, 'A2:B13', 5)
})
it('sort the grown table', async () => {
  const b = await liveWorkbook(withTable())
  await type(b, 'A11', { v: 7 })
  const range = b.sheet('Data').getRange('A2:B11').getRange()
  await b.run('sheet.command.sort-range', {
    ...b.at('Data'),
    range,
    orderRules: [{ type: 'asc', colIndex: 0 }],
    hasTitle: false,
  })
  expect(b.cell('Data', 'A2')).toBe(7)
  await check(b, 'A1:B11', 3)
})
it.each(['=SUM(B2:B10)', '=SUM(Sales[Amount])'])('a SUM below stays outside: %s', async (f) => {
  const b = await liveWorkbook(withTable())
  await type(b, 'B11', { f })
  await check(b, 'A1:B10', 1)
  expect(b.cell('Data', 'B11')).toBeNull()
})

it('grow a moved table and insert above its last row', async () => {
  const b = await liveWorkbook(withTable())
  const sheet = b.sheet('Data')
  await b.run('sheet.command.move-range', {
    fromRange: sheet.getRange('A1:B10').getRange(),
    toRange: sheet.getRange('F2:G11').getRange(),
  })
  await type(b, 'F12', { v: 7 })
  ins(b, 11)
  await check(b, 'F2:G13', 4)
  for (let i = 0; i < 4; i++) await b.run('univer.command.redo')
  expect(areaText(tablesOn(b.state(), b.at('Data').subUnitId)[0]!.area!)).toBe('F2:G13')
})

it('a duplicate keeps the grown range when the source grows again', async () => {
  const b = await liveWorkbook(withTable())
  await type(b, 'A11', { v: 7 })
  await b.run('sheet.command.copy-sheet', b.at('Data'))
  await type(b, 'A12', { v: 8 })
  const parts = unzipSync(await b.save())
  expect(strFromU8(parts[tablePart(0)]!)).toContain('ref="A1:B12"')
  expect(strFromU8(parts[tablePart(1)]!)).toMatch(/<table .*ref="A1:B11".*<autoFilter ref="A1:B11"/)
})

it('typing on a duplicate grows only its table', async () => {
  const b = await liveWorkbook(withTable())
  await b.run('sheet.command.copy-sheet', b.at('Data'))
  const copy = b.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet().getSheetName()
  await type(b, 'A11', { v: 7 }, copy)
  const parts = unzipSync(await b.save())
  expect(strFromU8(parts[tablePart(0)]!)).toContain('ref="A1:B10"')
  expect(strFromU8(parts[tablePart(1)]!)).toContain('ref="A1:B11"')
})

it('Undo of a duplicate keeps the grown source table', async () => {
  const b = await growColumn()
  await b.run('sheet.command.copy-sheet', b.at('Data'))
  await b.run('univer.command.undo')
  const parts = unzipSync(await b.save())
  expect(strFromU8(parts[tablePart(0)]!)).toMatch(/ref="A1:C10".*name="Column1"/)
  expect(parts[tablePart(1)]).toBeUndefined()
})
