// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Moved blocks: a table dragged whole goes along on the
// screen and in the file; a part of one stays, and no table lands on another.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { TableManager } from '@univerjs/preset-sheets-table'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** The made workbook with table Sales over A1:B10, columns Item and Amount. */
function withTable(): Uint8Array {
  const files = Object.fromEntries(
    Object.entries(
      unzipSync(madeWorkbook('<tableParts count="1"><tablePart r:id="rId1"/></tableParts>')),
    ).map(([name, bytes]) => [name, strFromU8(bytes)]),
  )
  const edit = (name: string, change: (xml: string) => string) => {
    files[name] = change(files[name]!)
  }
  for (const [cell, header] of [
    ['A1', 'Item'],
    ['B1', 'Amount'],
  ])
    edit('xl/worksheets/sheet1.xml', (xml) =>
      xml.replace(
        new RegExp(`<c r="${cell}">.*?</c>`),
        () => `<c r="${cell}" t="inlineStr"><is><t>${header}</t></is></c>`,
      ),
    )
  files['xl/tables/table1.xml'] =
    `<table xmlns="${MAIN}" id="1" name="Sales" displayName="Sales" ref="A1:B10" totalsRowShown="0"><autoFilter ref="A1:B10"/><tableColumns count="2"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Amount"/></tableColumns></table>`
  files['xl/worksheets/_rels/sheet1.xml.rels'] =
    `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/table" Target="../tables/table1.xml"/></Relationships>`
  edit('[Content_Types].xml', (xml) =>
    xml.replace(
      '</Types>',
      () =>
        '<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>',
    ),
  )
  return zipSync(
    Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)])),
  )
}

const drag = (from: string, to: string) =>
  f.runtime.univerAPI.executeCommand('sheet.command.move-range', {
    fromRange: f.worksheet.getRange(from).getRange(),
    toRange: f.worksheet.getRange(to).getRange(),
  })
/** The grid's own tables: where each stands and its columns. */
const onScreen = () =>
  f.runtime.univer
    .__getInjector()
    .get(TableManager)
    .getTablesBySubunitId(f.workbook.getId(), 'data')
    .map((table) => {
      const { startRow, startColumn, endRow, endColumn } = table.getRange()
      const area = f.worksheet.getRange(
        startRow,
        startColumn,
        endRow - startRow + 1,
        endColumn - startColumn + 1,
      )
      const names = table.getTableInfo().columns.map((column) => column.displayName)
      return `${area.getA1Notation()} ${names.join()}`
    })
const saved = async () => {
  const { parts } = await f.saved()
  return {
    tables: Object.keys(parts)
      .filter((name) => name.startsWith('xl/tables/'))
      .map((name) =>
        [
          ...parts[name]!.matchAll(
            /<(?:table|autoFilter) [^>]*?\bref="([^"]+)"|<tableColumn [^>]*?\bname="([^"]+)"/g,
          ),
        ].flatMap(([, ref, name]) => ref ?? name ?? []),
      ),
    sheet: parts['xl/worksheets/sheet1.xml']!,
  }
}

describe('a table dragged on its sheet', () => {
  it.each([
    ['A1:B10', 'F1:G10', 'F1:G10'],
    ['A1:B10', 'A13:B22', 'A13:B22'],
    ['A1:B10', 'B5:C14', 'B5:C14'],
    ['A1:D10', 'F3:I12', 'F3:G12'],
  ])('%s to %s takes the table to %s', async (from, to, at) => {
    f = await editWorkbook(client, withTable())
    expect(await drag(from, to)).toBe(true)
    expect(onScreen()).toEqual([`${at} Item,Amount`])
    const { tables } = await saved()
    expect(tables).toEqual([[at, at, 'Item', 'Amount']])
  })

  it('Undo and Redo take the table back and forth', async () => {
    f = await editWorkbook(client, withTable())
    await drag('A1:B10', 'F1:G10')
    await f.runtime.univerAPI.executeCommand('univer.command.undo')
    expect(onScreen()).toEqual(['A1:B10 Item,Amount'])
    await f.runtime.univerAPI.executeCommand('univer.command.redo')
    expect(onScreen()).toEqual(['F1:G10 Item,Amount'])
    expect((await saved()).tables).toEqual([['F1:G10', 'F1:G10', 'Item', 'Amount']])
  })

  it('a part of a table leaves it where it is', async () => {
    f = await editWorkbook(client, withTable())
    expect(await drag('B2:B10', 'F2:F10')).toBe(true)
    expect(onScreen()).toEqual(['A1:B10 Item,Amount'])
    expect((await saved()).tables).toEqual([['A1:B10', 'A1:B10', 'Item', 'Amount']])
  })

  it('a table made in the same session goes along, and none lands on another', async () => {
    f = await editWorkbook(client, withTable())
    const cells = [
      ['F1', 'Region'],
      ['F2', 'North'],
      ['F3', 'South'],
    ] as const
    for (const [cell, value] of cells) f.worksheet.getRange(cell).setValue(value)
    await f.runOps([{ op: 'add_table', sheetId: 'data', range: 'F1:F3', name: 'Regions' }] as never)
    const before = f.messages.length
    await drag('F1:F3', 'B4:B6')
    await drag('A1:B10', 'E2:F11')
    expect(f.messages.slice(before)).toHaveLength(2)
    expect(onScreen()).toEqual(['A1:B10 Item,Amount', 'F1:F3 Region'])

    await drag('F1:F3', 'H5:H7')
    expect(onScreen()).toEqual(['A1:B10 Item,Amount', 'H5:H7 Region'])
    expect(f.state.editJournal.tableAdds.map(({ area }) => area)).toEqual([
      { startRow: 4, endRow: 6, startColumn: 7, endColumn: 7 },
    ])
    await f.runtime.univerAPI.executeCommand('univer.command.undo')
    expect(f.state.editJournal.tableAdds[0]!.area).toMatchObject({ startRow: 0, startColumn: 5 })
    await f.runtime.univerAPI.executeCommand('univer.command.redo')
    expect((await saved()).tables[1]).toEqual(['H5:H7', 'H5:H7', 'Region'])
  })

  it('a column inserted in it stays in its place, and formulas go on reading it by name', async () => {
    f = await editWorkbook(client, withTable())
    f.worksheet.getRange('F1:G3').setValues([
      ['Region', 'Sum'],
      ['North', 4],
      ['South', 5],
    ])
    await f.runOps([{ op: 'add_table', sheetId: 'data', range: 'F1:G3', name: 'Regions' }] as never)
    f.worksheet.insertColumnsBefore(6, 1)
    f.worksheet.getRange('A20').setValue({ f: '=SUM(Regions[Sum])' })
    const reads = (sum: number) =>
      vi.waitFor(() => expect(f.worksheet.getRange('A20').getValue()).toBe(sum), 5000)
    await reads(9)
    const columns = onScreen()[1]!.split(' ').slice(1).join(' ')
    expect(columns).toMatch(/^Region,.*,Sum$/)

    await drag('F1:H3', 'F12:H14')
    expect(onScreen()[1]).toBe(`F12:H14 ${columns}`)
    f.worksheet.getRange('H13').setValue(6)
    await reads(11)
    await f.runtime.univerAPI.executeCommand('univer.command.undo')
    await f.runtime.univerAPI.executeCommand('univer.command.undo')
    expect(onScreen()[1]).toBe(`F1:H3 ${columns}`)
    await reads(9)
  })
})

describe('the filter of the sheet', () => {
  const filter = (ref: string, sort: string, by: string) =>
    `<autoFilter ref="${ref}"><filterColumn colId="1"><top10 val="3"/></filterColumn><sortState ref="${sort}"><sortCondition ref="${by}"/></sortState></autoFilter>`
  const inFile = async () => /<autoFilter.*<\/autoFilter>/.exec((await saved()).sheet)?.[0]
  const [whole, own] = ['A1:D10', filter('A1:D10', 'A2:D10', 'B2:B10')]

  it.each([
    [
      'goes along with a block that holds it',
      whole,
      'F1:I10',
      filter('F1:I10', 'F2:I10', 'G2:G10'),
    ],
    ['also over its own cells', whole, 'B3:E12', filter('B3:E12', 'B4:E12', 'C4:C12')],
    ['stays when its header does', 'A2:D10', 'F2:I10', own],
    ['stays when a block covers it', 'F1:I10', whole, own],
  ])('%s, on the screen and in the file', async (_title, from, to, expected) => {
    f = await editWorkbook(client, madeWorkbook(own))
    await drag(from, to)
    const history = (id: string) => f.runtime.univerAPI.executeCommand(`univer.command.${id}`)
    const onScreen = () => f.worksheet.getFilter()!.getRange().getA1Notation()
    await history('undo')
    expect(onScreen()).toBe(whole)
    expect(await inFile()).toBe(own)
    await history('redo')
    expect(expected).toContain(`<autoFilter ref="${onScreen()}">`)
    expect(await inFile()).toBe(expected)
  })
})
