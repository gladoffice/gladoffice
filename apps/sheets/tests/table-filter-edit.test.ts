// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, The filter of a file's table: what a choice in
// it changes in the saved file, and what it leaves.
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

it("the assistant sets a table's filter as its button does", async () => {
  await open(withTable())
  await f.runOps([
    { op: 'set_filter_criteria', sheetId: 'data', column: 'A', values: ['20', '30'] },
  ])
  const { columns, hidden } = await saved()
  expect({ columns, hidden }).toEqual({ columns: [0, 1], hidden: [4, 5, 6, 7, 8, 9] })
})
