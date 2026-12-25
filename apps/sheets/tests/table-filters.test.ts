// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, The filters of a sheet and its tables: several of them
// on one sheet, of which the grid holds one.
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, afterEach, expect, it } from 'vitest'
import { readSheetFeatures } from '../src/renderer/ai/workbook-readers'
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
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const part = (at: number) => `xl/tables/table${at + 1}.xml`

/** Two tables of two columns, One and Two; row n of columns A to D holds 10n to 10n + 3. */
function withTables(refs: [string, string], criteria = ['', ''], own = ''): Uint8Array {
  const files = unzipSync(
    madeWorkbook(
      `${own}<tableParts count="2"><tablePart r:id="rId1"/><tablePart r:id="rId2"/></tableParts>`,
    ),
  )
  const edit = (name: string, change: (xml: string) => string) => {
    files[name] = strToU8(change(files[name] ? strFromU8(files[name]) : ''))
  }
  for (const [at, ref] of refs.entries()) {
    const [, column, row] = /^([A-Z])(\d+)/.exec(ref)!
    const cells = [column!, String.fromCharCode(column!.charCodeAt(0) + 1)]
    for (const [n, cell] of cells.entries())
      edit(SHEET, (xml) =>
        xml.replace(
          new RegExp(`<c r="${cell}${row}">.*?</c>`),
          `<c r="${cell}${row}" t="inlineStr"><is><t>H${n + 1}</t></is></c>`,
        ),
      )
    const name = ['One', 'Two'][at]
    edit(
      part(at),
      () =>
        `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${at + 1}" name="${name}" displayName="${name}" ref="${ref}"><autoFilter ref="${ref}">${criteria[at]}</autoFilter><tableColumns count="2"><tableColumn id="1" name="H1"/><tableColumn id="2" name="H2"/></tableColumns></table>`,
    )
    edit('[Content_Types].xml', (xml) =>
      xml.replace(
        '</Types>',
        `<Override PartName="/${part(at)}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>`,
      ),
    )
  }
  edit(
    'xl/worksheets/_rels/sheet1.xml.rels',
    () =>
      `<Relationships xmlns="${PACKAGE}/relationships">${[1, 2].map((n) => `<Relationship Id="rId${n}" Type="${OFFICE}/table" Target="../tables/table${n}.xml"/>`).join('')}</Relationships>`,
  )
  return zipSync(files)
}
const STACKED: [string, string] = ['A1:B5', 'A7:B10']
const BESIDE: [string, string] = ['A1:B10', 'C1:D10']

const open = async (bytes: Uint8Array) => (f = await editWorkbook(client, bytes, 0, { rows: true }))
const criteria = (tableName: string, column: string, ...values: string[]): WorkbookOperation => ({
  op: 'set_filter_criteria',
  sheetId: 'data',
  tableName,
  column,
  values,
})
const run = async (...ops: WorkbookOperation[]) =>
  expect(await f.runOps(ops)).toMatchObject({ ok: true })
const hidden = () =>
  Array.from({ length: 12 }, (_, row) => row + 1).filter(
    (row) => !f.worksheet.getSheet().getRowVisible(row - 1),
  )
const inGrid = () => f.worksheet.getFilter()?.getRange().getA1Notation()
const select = async (address: string) => {
  f.workbook.setActiveSheet(f.worksheet)
  f.worksheet.setActiveRange(f.worksheet.getRange(address))
}
async function saved() {
  const { parts, bytes, result } = await f.saved()
  const rows = [...parts[SHEET]!.matchAll(/<row [^>]*?\br="(\d+)"[^>]*>/g)]
  return {
    bytes,
    result,
    one: parts[part(0)]!,
    two: parts[part(1)]!,
    sheet: parts[SHEET]!,
    hidden: rows.filter(([row]) => /\bhidden="(1|true)"/.test(row)).map(([, n]) => Number(n)),
  }
}

it('two tables of a sheet keep their own filters: set, saved, opened again, one cleared', async () => {
  await open(withTables(STACKED))
  await run(criteria('One', 'A', '20'), criteria('Two', 'A', '80', '90'))
  expect(hidden()).toEqual([3, 4, 5, 10])
  const { bytes, one, two, hidden: inFile } = await saved()
  expect(one).toContain('<filter val="20"/>')
  expect(two).toContain('<filter val="90"/>')
  expect(inFile).toEqual([3, 4, 5, 10])
  f.dispose()
  await open(bytes)
  expect(hidden()).toEqual([3, 4, 5, 10])
  await run({ op: 'clear_filter', sheetId: 'data', tableName: 'One' })
  expect(hidden()).toEqual([10])
  const cleared = await saved()
  expect(cleared.one).not.toContain('<filterColumn')
  expect(cleared.one).toContain('<autoFilter ref="A1:B5"')
  expect(cleared.two).toContain('<filter val="90"/>')
  expect(cleared.hidden).toEqual([10])
})

it('of two tables side by side, Clear in one leaves the rows the other hides', async () => {
  await open(withTables(BESIDE))
  await run(criteria('One', 'A', '20', '30', '40'), criteria('Two', 'C', '32', '42', '52'))
  expect(hidden()).toEqual([2, 5, 6, 7, 8, 9, 10])
  await run({ op: 'clear_filter', sheetId: 'data', tableName: 'One' })
  expect(hidden()).toEqual([2, 6, 7, 8, 9, 10])
  await run({ op: 'clear_filter', sheetId: 'data', tableName: 'Two' })
  expect(hidden()).toEqual([])
  expect((await saved()).hidden).toEqual([])
})

it('the grid has the filter of the table the selection is in, which is no edit', async () => {
  await open(withTables(STACKED))
  expect(inGrid()).toBe('A1:B5')
  await select('B8')
  expect(inGrid()).toBe('A7:B10')
  await select('D3')
  expect(inGrid()).toBe('A7:B10')
  await select('A2')
  expect(inGrid()).toBe('A1:B5')
  expect((await saved()).result).toBe('unchanged')
})

it('an Undo and a Redo go to the filter of their table, whichever is in the grid', async () => {
  await open(withTables(STACKED))
  await select('A2')
  await f.command('sheet.command.set-filter-criteria', {
    col: 0,
    criteria: { colId: 0, filters: { filters: ['20'] } },
  })
  expect(hidden()).toEqual([3, 4, 5])
  await select('A8')
  await f.command('univer.command.undo')
  expect(hidden()).toEqual([])
  await select('A8')
  await f.command('univer.command.redo')
  expect(hidden()).toEqual([3, 4, 5])
  const { one, two } = await saved()
  expect(one).toContain('<filter val="20"/>')
  expect(two).not.toContain('<filterColumn')
})

it('a colour or dynamic criterion stays in the file until its column is changed', async () => {
  const colour = '<filterColumn colId="1"><colorFilter dxfId="0"/></filterColumn>'
  await open(withTables(STACKED, [colour, colour]))
  await run(criteria('One', 'A', '20'), criteria('Two', 'B', '81'))
  const { one, two } = await saved()
  expect(one).toContain(colour)
  expect(one).toContain('<filter val="20"/>')
  expect(two).not.toContain('colorFilter')
  expect(two).toContain('<filter val="81"/>')
})

it('a filter that waits moves with an inserted row and hides anew when it is reapplied', async () => {
  await open(withTables(STACKED))
  await run(criteria('Two', 'A', '80'), criteria('One', 'A', '20'))
  await run({ op: 'insert_rows', sheetId: 'data', row: 1, count: 1 })
  expect(hidden()).toEqual([4, 5, 6, 10, 11])
  await run({ op: 'set_cell', sheetId: 'data', address: 'A10', value: 80 })
  await run({ op: 'reapply_filter', sheetId: 'data' })
  expect(hidden()).toEqual([4, 5, 6, 11])
  const { two, hidden: inFile } = await saved()
  expect(two).toContain('<autoFilter ref="A8:B11">')
  expect(inFile).toEqual([4, 5, 6, 11])
})

it("the sheet's own filter and a table's are apart: the one goes, the other stays", async () => {
  const own = '<autoFilter ref="D1:D10"/>'
  await open(withTables(STACKED, ['', ''], own))
  expect(inGrid()).toBe('D1:D10')
  await run(criteria('One', 'A', '20', '30'), {
    op: 'set_filter_criteria',
    sheetId: 'data',
    column: 'D',
    values: ['23', '83'],
  })
  expect(hidden()).toEqual([3, 4, 5, 6, 7, 9, 10])
  await run({ op: 'clear_filter', sheetId: 'data' })
  expect(hidden()).toEqual([4, 5])
  const { one, sheet, hidden: inFile } = await saved()
  expect(sheet).not.toContain('<autoFilter')
  expect(one).toContain('<filter val="30"/>')
  expect(inFile).toEqual([4, 5])
})

it('an op that several tables fit is refused with their names, and the assistant reads them all', async () => {
  await open(withTables(STACKED))
  const refused = await f.runOps([
    { op: 'set_filter_criteria', sheetId: 'data', column: 'A', values: ['20'] },
  ])
  expect(JSON.stringify(refused)).toMatch(/give tableName: .*One.*Two/)
  expect(hidden()).toEqual([])
  await run(criteria('Two', 'A', '80'))
  const report = readSheetFeatures(
    {
      univerRef: { current: f.runtime },
      lazyWorkbookRef: { current: f.state },
      adapterRef: { current: null as never },
    },
    'data',
  )
  expect(report).toContain('Filter of table One: A1:B5 (no column criteria)')
  expect(report).toContain('Filter of table Two: A7:B10;A keeps [80]')
})
