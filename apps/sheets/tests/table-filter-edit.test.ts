// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, The filter of a file's table: what a choice in
// it changes in the saved file, and what it leaves.
import { ICommandService, RANGE_TYPE } from '@univerjs/core'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { SmartToggleSheetsFilterCommand } from '@univerjs/sheets-filter'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, afterEach, expect, it } from 'vitest'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

const TABLE = 'xl/tables/table1.xml'
const SHEET = 'xl/worksheets/sheet1.xml'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
/** the file's choice in column B: 21, 31, 41 and 51, the rows 2 to 5 */
const AMOUNTS =
  '<filterColumn colId="1"><filters><filter val="21"/><filter val="31"/><filter val="41"/><filter val="51"/></filters></filterColumn>'

/** Table Sales over A1:C10 with its totals in row 10; column A holds 20, 30, … 90 in rows 2 to 9. */
function withTable(criteria = AMOUNTS, hidden = [6, 7, 8, 9], sort = ''): Uint8Array {
  const files = unzipSync(
    madeWorkbook('<tableParts count="1"><tablePart r:id="rId1"/></tableParts>'),
  )
  const edit = (name: string, change: (xml: string) => string) => {
    files[name] = strToU8(change(files[name] ? strFromU8(files[name]) : ''))
  }
  edit(SHEET, (xml) =>
    ['Item', 'Amount', 'Kind']
      .reduce(
        (now, header, at) =>
          now.replace(
            new RegExp(`<c r="${'ABC'[at]}1">.*?</c>`),
            `<c r="${'ABC'[at]}1" t="inlineStr"><is><t>${header}</t></is></c>`,
          ),
        xml,
      )
      .replace(/<row r="(\d+)"/g, (row, n) =>
        hidden.includes(Number(n)) ? `${row} hidden="1"` : row,
      ),
  )
  edit(
    TABLE,
    () =>
      `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="Sales" displayName="Sales" ref="A1:C10" totalsRowCount="1"><autoFilter ref="A1:C9">${criteria}</autoFilter>${sort}<tableColumns count="3"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Amount"/><tableColumn id="3" name="Kind"/></tableColumns></table>`,
  )
  edit(
    'xl/worksheets/_rels/sheet1.xml.rels',
    () =>
      `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/table" Target="../tables/table1.xml"/></Relationships>`,
  )
  edit('[Content_Types].xml', (xml) =>
    xml.replace(
      '</Types>',
      `<Override PartName="/${TABLE}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>`,
    ),
  )
  return zipSync(files)
}
const open = async (bytes: Uint8Array) => (f = await editWorkbook(client, bytes, 0, { rows: true }))
/** what the Confirm of the button's panel runs, on the grid's column `col` */
const choose = (col: number, ...values: string[]) =>
  f.command('sheet.command.set-filter-criteria', {
    col,
    criteria: { colId: col, filters: { filters: values } },
  })
/** the rows the grid hides, as the file numbers them */
const hiddenOnScreen = () =>
  Array.from({ length: 12 }, (_, row) => row + 1).filter(
    (row) => !f.worksheet.getSheet().getRowVisible(row - 1),
  )
async function saved() {
  const { parts, bytes } = await f.saved()
  const table = parts[TABLE]!
  return {
    bytes,
    table,
    columns: [...table.matchAll(/<filterColumn colId="(\d+)"/g)].map(([, id]) => Number(id)),
    hidden: [...parts[SHEET]!.matchAll(/<row [^>]*?\br="(\d+)"[^>]*>/g)]
      .filter(([row]) => /\bhidden="(1|true)"/.test(row))
      .map(([, n]) => Number(n)),
  }
}

it("a choice in one column of a file's table keeps the other column's, on screen, in the file and opened again", async () => {
  await open(withTable())
  expect(hiddenOnScreen()).toEqual([6, 7, 8, 9])
  await choose(0, '20', '30', '70')
  // 70 is in row 7, which column B hides; row 10 holds the totals
  const rows = [4, 5, 6, 7, 8, 9]
  expect(hiddenOnScreen()).toEqual(rows)
  const { bytes, columns, hidden, table } = await saved()
  expect({ columns, hidden }).toEqual({ columns: [0, 1], hidden: rows })
  expect(table).toContain('<autoFilter ref="A1:C9">')
  expect(table).toContain('totalsRowCount="1"')
  f.dispose()
  await open(bytes)
  expect(hiddenOnScreen()).toEqual(rows)
  expect((await f.saved()).result).toBe('unchanged')
})

it("what the grid has no form for stays in a table's filter: a date group, a hidden button, a sort", async () => {
  // as dates 21 to 51 are in these months of 1900 and 61 to 91 are not
  const group =
    '<filterColumn colId="1"><filters><dateGroupItem year="1900" month="1" dateTimeGrouping="month"/><dateGroupItem year="1900" month="2" dateTimeGrouping="month"/></filters></filterColumn>'
  const button = '<filterColumn colId="2" hiddenButton="1"/>'
  const sort = '<sortState ref="A2:C9"><sortCondition ref="A2:A9"/></sortState>'
  await open(withTable(group + button, [6, 7, 8, 9], sort))
  await choose(0, '20', '70')
  const { table, hidden } = await saved()
  for (const kept of [group, button.replace('/>', ''), sort]) expect(table).toContain(kept)
  // 70 is in row 7, which the date group hides
  expect(hidden).toEqual([3, 4, 5, 6, 7, 8, 9])
})

it("Clear takes a table's criteria away and shows its rows, and the button stays", async () => {
  await open(withTable())
  await f.command('sheet.command.clear-filter-criteria')
  expect(hiddenOnScreen()).toEqual([])
  const { columns, hidden, table } = await saved()
  expect({ columns, hidden }).toEqual({ columns: [], hidden: [] })
  expect(table).toMatch(/<autoFilter ref="A1:C9"\s*(\/>|><\/autoFilter>)/)
})

it("the Undo of a choice in a table's filter leaves nothing to save", async () => {
  await open(withTable())
  await choose(0, '20')
  expect(hiddenOnScreen()).toEqual([3, 4, 5, 6, 7, 8, 9])
  await f.command('univer.command.undo')
  expect(hiddenOnScreen()).toEqual([6, 7, 8, 9])
  const { columns, hidden } = await saved()
  expect({ columns, hidden }).toEqual({ columns: [1], hidden: [6, 7, 8, 9] })
})

it('a choice in a table that an inserted row moved is written where the table is', async () => {
  await open(withTable())
  await f.runOps([{ op: 'insert_rows', sheetId: 'data', row: 1, count: 1 }])
  await choose(0, '20')
  expect(hiddenOnScreen()).toEqual([4, 5, 6, 7, 8, 9, 10])
  const { columns, hidden, table } = await saved()
  expect({ columns, hidden }).toEqual({ columns: [0, 1], hidden: [4, 5, 6, 7, 8, 9, 10] })
  expect(table).toContain('<autoFilter ref="A2:C10">')
})

it('a table without a header has no filter, as no save could write one', async () => {
  const files = unzipSync(withTable('', []))
  files[TABLE] = strToU8(
    strFromU8(files[TABLE]!)
      .replace(' ref=', ' headerRowCount="0" ref=')
      .replace(/<autoFilter.*<\/autoFilter>/, ''),
  )
  await open(zipSync(files))
  expect(f.worksheet.getFilter()).toBeNull()
  const range = { startRow: 0, endRow: 8, startColumn: 0, endColumn: 2 }
  await f.command('sheet.command.set-filter-range', { range })
  expect(f.worksheet.getFilter()).toBeNull()
})

it('a table whose filter buttons are off gets no filter, and a later table keeps its own', async () => {
  const files = unzipSync(withTable('', []))
  const sales = strFromU8(files[TABLE]!).replace(/<autoFilter.*<\/autoFilter>/, '')
  files[TABLE] = strToU8(sales)
  await open(zipSync(files))
  expect(f.worksheet.getFilter()).toBeNull()
  await choose(0, '20')
  expect((await f.saved()).result).toBe('unchanged')
  f.dispose()

  // Sales is now column A alone, and Later, with its buttons on, is B1:C9
  const second = TABLE.replace('1.xml', '2.xml')
  const [item, amount, kind] = sales.match(/<tableColumn .*?\/>/g)!
  const columns = (...of: string[]) =>
    `<tableColumns count="${of.length}">${of.join('')}</tableColumns>`
  files[TABLE] = strToU8(
    sales.replace('A1:C10', 'A1:A10').replace(/<tableColumns.*<\/tableColumns>/, columns(item!)),
  )
  files[second] = strToU8(
    sales
      .replace('id="1" name="Sales" displayName="Sales"', 'id="2" name="Later" displayName="Later"')
      .replace('ref="A1:C10" totalsRowCount="1">', 'ref="B1:C9"><autoFilter ref="B1:C9"/>')
      .replace(/<tableColumns.*<\/tableColumns>/, columns(amount!, kind!)),
  )
  const edit = (name: string, from: string, to: string) => {
    files[name] = strToU8(strFromU8(files[name]!).replace(from, to))
  }
  edit(
    SHEET,
    '<tableParts count="1"><tablePart r:id="rId1"/>',
    '<tableParts count="2"><tablePart r:id="rId1"/><tablePart r:id="rId2"/>',
  )
  edit(
    'xl/worksheets/_rels/sheet1.xml.rels',
    '</Relationships>',
    `<Relationship Id="rId2" Type="${OFFICE}/table" Target="../tables/table2.xml"/></Relationships>`,
  )
  edit(
    '[Content_Types].xml',
    '</Types>',
    `<Override PartName="/${second}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>`,
  )
  await open(zipSync(files))
  await choose(1, '21', '31')
  expect(hiddenOnScreen()).toEqual([4, 5, 6, 7, 8, 9])
  const { parts } = await f.saved()
  expect(parts[TABLE]).not.toContain('<autoFilter')
  expect(parts[second]).toContain('<filterColumn colId="0"')
})

it("a filter laid on a table whose buttons are off covers the table's rows without its totals", async () => {
  const files = unzipSync(withTable('', []))
  files[TABLE] = strToU8(strFromU8(files[TABLE]!).replace(/<autoFilter.*<\/autoFilter>/, ''))
  // the whole table as the grid spreads a cell's Filter, and a part of it
  for (const [endRow, endColumn] of [
    [9, 2],
    [4, 1],
  ] as const) {
    await open(zipSync(files))
    await f.runOps([{ op: 'insert_rows', sheetId: 'data', row: 1, count: 1 }])
    // the grid's interface registers it
    const commands = f.runtime.univer.__getInjector().get(ICommandService)
    commands.registerCommand(SmartToggleSheetsFilterCommand)
    f.workbook.setActiveSheet(f.worksheet)
    f.worksheet.setActiveRange(f.worksheet.getRange(1, 0, endRow + 1, endColumn + 1))
    const selected = () => f.worksheet.getSelection()?.getActiveRange()?.getA1Notation()
    const before = selected()
    await f.command('sheet.command.smart-toggle-filter')
    expect(f.worksheet.getFilter()?.getRange().getA1Notation()).toBe('A2:C10')
    await choose(0, '20')
    expect(hiddenOnScreen()).toEqual([4, 5, 6, 7, 8, 9, 10])
    const { hidden, table } = await saved()
    expect(hidden).toEqual([4, 5, 6, 7, 8, 9, 10])
    expect(table).toContain('<autoFilter ref="A2:C10">')
    // the grid hands the command the selection's own range: Delete still empties only what is selected
    expect(selected()).toBe(before)
    await f.command('sheet.command.clear-filter-criteria')
    const rows = () => f.worksheet.getRange('A3:C11').getValues()
    const kept = rows().map((row, r) =>
      row.map((value, c) => (r < endRow && c <= endColumn ? null : value)),
    )
    await f.command('sheet.command.clear-selection-content')
    expect(rows()).toEqual(kept)
    f.dispose()
  }
  await open(zipSync(files))
})

it('the totals row never joins the filter of its table: typed into, undone, below an inserted row, opened again', async () => {
  const area = () => f.worksheet.getFilter()?.getRange().getA1Notation()
  await open(withTable('', []))
  await f.worksheet.getRange('A10').setValue('Total')
  expect(area()).toBe('A1:C9')
  await f.command('sheet.command.clear-selection-content', {
    ranges: [{ startRow: 9, endRow: 9, startColumn: 0, endColumn: 2 }],
  })
  await f.command('univer.command.undo')
  expect(area()).toBe('A1:C9')
  await f.runOps([{ op: 'set_cell', sheetId: 'data', address: 'B10', value: 7 }])
  expect(area()).toBe('A1:C9')
  // a row inserted above the totals and filled is one of the table's, until its Undo
  const insert = { op: 'insert_rows' as const, sheetId: 'data', row: 10, count: 1 }
  await f.runOps([insert])
  await f.worksheet.getRange('A10').setValue(20)
  expect(area()).toBe('A1:C10')
  await f.command('univer.command.undo')
  await f.command('univer.command.undo')
  expect(area()).toBe('A1:C9')
  await f.runOps([insert])
  await f.worksheet.getRange('A10').setValue(20)
  await f.worksheet.getRange('A11').setValue('Sum')
  await choose(0, '20')
  const rows = [3, 4, 5, 6, 7, 8, 9]
  expect(hiddenOnScreen()).toEqual(rows)
  await f.command('sheet.command.re-calc-filter')
  expect(hiddenOnScreen()).toEqual(rows)
  const { bytes, hidden, table } = await saved()
  expect(hidden).toEqual(rows)
  expect(table).toContain('<autoFilter ref="A1:C10">')
  f.dispose()
  await open(bytes)
  await f.command('sheet.command.clear-filter-criteria')
  expect(hiddenOnScreen()).toEqual([])
  expect((await saved()).hidden).toEqual([])
})

it('a filter has all rows of its table after the totals row is deleted and undone, and rows moved to just above it', async () => {
  const area = () => f.worksheet.getFilter()?.getRange().getA1Notation()
  const rows = (startRow: number, endRow = startRow) => ({
    startRow,
    endRow,
    startColumn: 0,
    endColumn: 25,
    rangeType: RANGE_TYPE.ROW,
  })
  await open(withTable('', []))
  await f.command('sheet.command.remove-row', { range: rows(9) })
  await f.command('univer.command.undo')
  expect(area()).toBe('A1:C9')
  await choose(0, '20')
  expect(hiddenOnScreen()).toEqual([3, 4, 5, 6, 7, 8, 9])
  expect((await saved()).table).toContain('<autoFilter ref="A1:C9">')
  f.dispose()

  await open(withTable('', []))
  const [from, to] = [rows(2, 3), rows(9, 10)]
  const selections = f.runtime.univer.__getInjector().get(SheetsSelectionsService)
  selections.setSelections([{ range: from, primary: null, style: null }])
  await f.command('sheet.command.move-rows', { range: from, fromRange: from, toRange: to })
  // the rows of 30 and 40 are the last two now
  expect(f.worksheet.getRange('A9').getValue()).toBe(40)
  expect(area()).toBe('A1:C9')
  await choose(0, '30')
  expect(hiddenOnScreen()).toEqual([2, 3, 4, 5, 6, 7, 9])
  await f.command('univer.command.undo')
  await f.command('univer.command.undo')
  expect(area()).toBe('A1:C9')
})

it('what is typed below a table stays out of its filter, as the table does not grow, and the save takes it', async () => {
  const files = unzipSync(withTable('', []))
  files[TABLE] = strToU8(strFromU8(files[TABLE]!).replace('A1:C10" totalsRowCount="1"', 'A1:C9"'))
  await open(zipSync(files))
  await f.worksheet.getRange('A10').setValue(100)
  await choose(0, '20')
  expect(hiddenOnScreen()).toEqual([3, 4, 5, 6, 7, 8, 9])
  const { hidden, table } = await saved()
  expect(hidden).toEqual([3, 4, 5, 6, 7, 8, 9])
  expect(table).toContain('<autoFilter ref="A1:C9">')
})

it("the assistant sets a table's filter as its button does", async () => {
  await open(withTable())
  await f.runOps([
    { op: 'set_filter_criteria', sheetId: 'data', column: 'A', values: ['20', '30'] },
  ])
  const { columns, hidden } = await saved()
  expect({ columns, hidden }).toEqual({ columns: [0, 1], hidden: [4, 5, 6, 7, 8, 9] })
})

it('the assistant deletes the filtered table column and restores its rows on save', async () => {
  await open(withTable())
  expect(hiddenOnScreen()).toEqual([6, 7, 8, 9])
  await f.runOps([{ op: 'delete_cols', sheetId: 'data', column: 'B', count: 1 }] as never)
  expect(hiddenOnScreen()).toEqual([])
  const { columns, hidden } = await saved()
  expect({ columns, hidden }).toEqual({ columns: [], hidden: [] })
})
