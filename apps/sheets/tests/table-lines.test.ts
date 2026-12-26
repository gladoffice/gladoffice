// SPDX-License-Identifier: Apache-2.0
// Rows and columns deleted, inserted or dragged across a table
// (docs/spec/editors/spreadsheet.md, Tables and their lines).
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { TableManager } from '@univerjs/preset-sheets-table'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { t } from '../src/renderer/i18n/locale'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { SHEET, tablePart, withTable, withTables } from './helpers/table-workbook'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

/** Rows counted from 1, as they are shown. */
const rows = (first: number, last: number) => ({
  startRow: first - 1,
  endRow: last - 1,
  startColumn: 0,
  endColumn: f.worksheet.getMaxColumns() - 1,
  rangeType: 1,
})
const deleteRows = (first: number, last: number) =>
  f.command('sheet.command.remove-row-by-range', { range: rows(first, last) })
const deleteColumns = (startColumn: number, endColumn: number) =>
  f.command('sheet.command.remove-col-by-range', {
    range: {
      startRow: 0,
      endRow: f.worksheet.getMaxRows() - 1,
      startColumn,
      endColumn,
      rangeType: 2,
    },
  })
/** Drags whole rows before the row `to`. */
const dragRows = (first: number, last: number, to: number) =>
  f.command('sheet.command.move-rows', {
    fromRange: rows(first, last),
    toRange: rows(to, to + last - first),
    range: rows(first, last),
  })
/** Where the grid's own tables stand. */
const onScreen = () =>
  f.runtime.univer
    .__getInjector()
    .get(TableManager)
    .getTablesBySubunitId(f.workbook.getId(), 'data')
    .map((table) => {
      const { startRow, startColumn, endRow, endColumn } = table.getRange()
      return f.worksheet
        .getRange(startRow, startColumn, endRow - startRow + 1, endColumn - startColumn + 1)
        .getA1Notation()
    })
const refOf = (xml: string) => /<table [^>]*?\bref="([^"]+)"/.exec(xml)?.[1]

describe('tables stand on the screen where the file has them, and are back with Undo', () => {
  const before = ['A2:B5', 'A7:B10']
  it.each([
    ['rows deleted across the end of one', () => deleteRows(4, 6), ['A2:B3', 'A4:B7']],
    ['rows deleted above', () => deleteRows(1, 1), ['A1:B4', 'A6:B9']],
    ['the row above dragged below', () => dragRows(1, 1, 12), ['A1:B4', 'A6:B9']],
    ['a table dragged by its rows', () => dragRows(7, 10, 1), ['A6:B9', 'A1:B4']],
    ['a row dragged out of one', () => dragRows(4, 4, 12), ['A2:B4', 'A6:B9']],
  ])('%s', async (_, strike, after) => {
    f = await editWorkbook(client, withTables(['A2:B5', 'A7:B10']))
    await strike()
    const { parts } = await f.saved()
    const inFile = [0, 1].map((at) => refOf(parts[tablePart(at)]!))
    expect({ inFile, onScreen: onScreen() }).toEqual({ inFile: after, onScreen: after })
    await f.command('univer.command.undo')
    expect(onScreen()).toEqual(before)
    await f.command('univer.command.redo')
    expect(onScreen()).toEqual(after)
  })

  it.each([
    ['its first', 0, 0, ['A2:A5', 'C7:D10']],
    ['its last', 1, 1, ['A2:A5', 'C7:D10']],
    ['one across its end', 4, 6, ['A2:B5', 'D7:D10']],
  ])('columns deleted while another sheet is open: %s', async (_, first, last, after) => {
    f = await editWorkbook(client, withTables(['A2:B5', 'D7:E10']))
    f.workbook.setActiveSheet(f.workbook.getSheetBySheetId('total')!)
    const range = { startRow: 0, endRow: 199, startColumn: first, endColumn: last, rangeType: 2 }
    await f.command('sheet.command.remove-col-by-range', { subUnitId: 'data', range })
    const { parts } = await f.saved()
    expect([0, 1].map((at) => refOf(parts[tablePart(at)]!))).toEqual(after)
    expect(onScreen().sort()).toEqual(after)
    await f.command('univer.command.undo')
    expect(onScreen().sort()).toEqual(['A2:B5', 'D7:E10'])
  })

  it('rows deleted on another sheet than the open one', async () => {
    f = await editWorkbook(client, withTable())
    const range = { startRow: 0, endRow: 2, startColumn: 0, endColumn: 5, rangeType: 1 }
    await f.command('sheet.command.remove-row-by-range', { subUnitId: 'total', range })
    expect(f.messages).toEqual([])
    expect(onScreen()).toEqual(['A1:B10'])
  })
})

/** The formulas of F12 and of the name `Total`, as the grid and as the file have them. */
const formulas = async () => {
  const { parts } = await f.saved()
  return {
    grid: f.worksheet.getRange('F12').getFormula(),
    file: [
      ...parts[SHEET]!.matchAll(/<f>([^<]*)<\/f>/g),
      ...parts['xl/workbook.xml']!.matchAll(/<definedName name="Total">([^<]*)</g),
    ].map(([, text]) => text),
  }
}
const readsTable = (reference: string) => {
  f.worksheet.getRange('F12').setValue({ f: `=SUM(${reference})` })
  f.workbook.insertDefinedName('Total', `=SUM(${reference})`)
}

describe('a header of a table made in this session dragged away, in one save with an inserted row', () => {
  it.each([
    ['out of the table', 'F4', ['Item', 'Column1', 'Tax'], 'Column1'],
    ['over another', 'A4', ['Sum', 'Column1', 'Tax'], 'Sum'],
  ])('%s: header, column and formulas are one again', async (_, to, names, read) => {
    f = await editWorkbook(client, madeWorkbook())
    f.worksheet.getRange('A3:C3').setValues([['Item', 'Sum', 'Tax']])
    const table = { op: 'add_table', sheetId: 'data', range: 'A3:C6', name: 'Regions' }
    await f.runOps([table] as never)
    f.worksheet.getRange('F12').setValue({ f: '=SUM(Regions[Sum])' })
    await f.command('sheet.command.insert-row-by-range', { range: rows(2, 2) })
    await f.command('sheet.command.move-range', {
      fromRange: f.worksheet.getRange('B4').getRange(),
      toRange: f.worksheet.getRange(to).getRange(),
    })
    const { parts } = await f.saved()
    const columns = parts[tablePart(0)]!.matchAll(/<tableColumn [^>]*?\bname="([^"]+)"/g)
    expect([...columns].map(([, name]) => name)).toEqual(names)
    expect(parts[SHEET]).toMatch(/<c r="B4"[^>]*>(<is><t[^>]*>)Column1</)
    expect(parts[SHEET]).toContain(`<f>SUM(Regions[${read}])</f>`)
  })
})

describe('what names a deleted column or table is #REF! in the file, and has its words back with Undo', () => {
  it("a column of a file's table", async () => {
    f = await editWorkbook(client, withTable())
    readsTable('Sales[Amount]')
    await deleteColumns(1, 1)
    expect((await formulas()).file).toEqual(['SUM(#REF!)', 'SUM(#REF!)'])
    await f.command('univer.command.undo')
    const back = 'SUM(Sales[Amount])'
    expect(await formulas()).toEqual({ grid: `=${back}`, file: [back, back] })
  })

  it.each([
    ['its header row', () => deleteRows(1, 1)],
    ['a column', () => deleteColumns(1, 1)],
  ])('a table made in this session, without %s', async (_, strike) => {
    f = await editWorkbook(client, madeWorkbook())
    f.worksheet.getRange('A1:C1').setValues([['Item', 'Sum', 'Tax']])
    const table = { op: 'add_table', sheetId: 'data', range: 'A1:C5', name: 'Regions' }
    await f.runOps([table] as never)
    readsTable('Regions[Sum]')
    await strike()
    expect((await formulas()).file).toEqual(['SUM(#REF!)', 'SUM(#REF!)'])
    await f.command('univer.command.undo')
    const back = 'SUM(Regions[Sum])'
    expect(await formulas()).toEqual({ grid: `=${back}`, file: [back, back] })
  })
})

const insertColumn = (startColumn: number) =>
  f.command('sheet.command.insert-col-by-range', {
    range: { startRow: 0, endRow: 199, startColumn, endColumn: startColumn, rangeType: 2 },
  })
const sessionTable = async () => {
  f = await editWorkbook(client, madeWorkbook())
  f.worksheet.getRange('A1:C1').setValues([['Item', 'Sum', 'Tax']])
  const table = { op: 'add_table', sheetId: 'data', range: 'A1:C5', name: 'Regions' }
  await f.runOps([table] as never)
}

it.each([
  ['all its rows of data', false, 2, 5],
  ['its header row', false, 1, 1],
  ['all its rows of data on a sheet that is not open', true, 2, 5],
  ['its header row on a sheet that is not open', true, 1, 1],
])('a table made in this session goes from the screen without %s', async (_, away, first, last) => {
  await sessionTable()
  if (away) f.workbook.setActiveSheet(f.workbook.getSheetBySheetId('total')!)
  await f.command('sheet.command.remove-row-by-range', {
    subUnitId: 'data',
    range: rows(first, last),
  })
  expect(onScreen()).toEqual([])
  expect((await f.saved()).parts[tablePart(0)]).toBeUndefined()
  await f.command('univer.command.undo')
  expect(onScreen()).toEqual(['A1:C5'])
  await f.command('univer.command.redo')
  expect(onScreen()).toEqual([])
})

describe('a name no column has any more is #REF! in the file after a deletion, whoever had it', () => {
  const opened = {
    Sales: async () => void (f = await editWorkbook(client, withTable())),
    Regions: sessionTable,
  }
  describe('Undo of the last column deletion saves a name the table never had as written', () => {
    it.each(['Sales', 'Regions'] as const)('%s', async (table) => {
      await opened[table]()
      const reference = `${table}[Later]`
      readsTable(reference)
      const lost = ['SUM(#REF!)', 'SUM(#REF!)']
      await deleteColumns(1, 1)
      if (table === 'Regions') {
        await deleteColumns(1, 1)
        await f.command('univer.command.undo')
      }
      expect((await formulas()).file).toEqual(lost)
      await f.command('univer.command.undo')
      const back = `SUM(${reference})`
      expect(await formulas()).toEqual({ grid: `=${back}`, file: [back, back] })
      await f.command('univer.command.redo')
      expect((await formulas()).file).toEqual(lost)
    })
  })

  it.each([
    ['Sales', 'renamed'],
    ['Sales', 'inserted'],
    ['Regions', 'renamed'],
    ['Regions', 'inserted'],
  ] as const)('%s: a column %s in this session', async (table, how) => {
    await opened[table]()
    if (how === 'inserted') await insertColumn(1)
    f.worksheet.getRange('B1').setValue('Net')
    readsTable(`${table}[Net]`)
    await deleteColumns(1, 1)
    expect((await formulas()).file).toEqual(['SUM(#REF!)', 'SUM(#REF!)'])
    await f.command('univer.command.undo')
    const back = `SUM(${table}[Net])`
    expect(await formulas()).toEqual({ grid: `=${back}`, file: [back, back] })
  })

  it.each([
    ['Regions[[#Headers],[Net]]', '#REF!'],
    ['Regions[[Item]:[Net]]', '#REF!'],
    ['Regions[[#All],[Item]:[Tax]]', 'Regions[[#All],[Item]:[Tax]]'],
    ['Regions[#Headers]', 'Regions[#Headers]'],
    ['Regions[ Item ]', 'Regions[ Item ]'],
  ])('%s', async (reference, text) => {
    await sessionTable()
    f.worksheet.getRange('B1').setValue('Net')
    readsTable(reference)
    await deleteColumns(1, 1)
    expect((await formulas()).file).toEqual([`SUM(${text})`, `SUM(${text})`])
  })

  it('a deletion beside the table changes no name', async () => {
    await sessionTable()
    readsTable('Regions[Later]')
    await deleteColumns(3, 3)
    expect((await formulas()).file).toEqual(['SUM(Regions[Later])', 'SUM(Regions[Later])'])
  })
})

it("the assistant's delete_rows may reach past the last row of the grid", async () => {
  f = await editWorkbook(client, withTable())
  const last = f.worksheet.getMaxRows()
  for (const row of [last - 4, last + 50]) {
    const op = { op: 'delete_rows', sheetId: 'data', row, count: 20 }
    expect(await f.runOps([op] as never)).toMatchObject({ ok: true })
  }
  expect(f.worksheet.getMaxRows()).toBe(last - 5)
})

describe('a column that has the name of a deleted one is read by the formulas that say it', () => {
  const removed = () => deleteColumns(1, 1)
  it.each([
    ['inserted and named so', 'Amount', () => insertColumn(1), () => deleteColumns(2, 2), 'B1'],
    ['another header typed over', 'Item', () => deleteColumns(0, 0), () => undefined, 'A1'],
  ])("a file's table, %s", async (_, name, first, second, header) => {
    f = await editWorkbook(client, withTable())
    await first()
    await second()
    f.worksheet.getRange(header).setValue(name)
    readsTable(`Sales[${name}]`)
    const text = `SUM(Sales[${name}])`
    expect((await formulas()).file).toEqual([text, text])
  })

  it('a table made in this session', async () => {
    f = await editWorkbook(client, madeWorkbook())
    f.worksheet.getRange('A1:C1').setValues([['Item', 'Sum', 'Tax']])
    const table = { op: 'add_table', sheetId: 'data', range: 'A1:C5', name: 'Regions' }
    await f.runOps([table] as never)
    await removed()
    f.worksheet.getRange('B1').setValue('Sum')
    readsTable('Regions[Sum]')
    expect((await formulas()).file).toEqual(['SUM(Regions[Sum])', 'SUM(Regions[Sum])'])
  })

  it('a name is left as written where the save may name a column otherwise than the grid', async () => {
    f = await editWorkbook(client, withTable())
    await removed()
    f.worksheet.getRange('A1').setValue(2024)
    f.workbook.insertDefinedName('Total', '=SUM(Sales[Amount])')
    expect((await formulas()).file).toEqual(['SUM(Sales[Amount])'])
  })
})

/** Table Sales with its last row as a totals row. */
const withTotals = () => {
  const files = unzipSync(withTable())
  const xml = strFromU8(files[tablePart(0)]!)
    .replace('totalsRowShown="0"', 'totalsRowCount="1"')
    .replace('<autoFilter ref="A1:B10"', '<autoFilter ref="A1:B9"')
  return zipSync({ ...files, [tablePart(0)]: strToU8(xml) })
}

describe('the totals row of a table of the file', () => {
  it.each([
    ['deleted', () => deleteRows(10, 10)],
    ['deleted with rows around it', () => deleteRows(9, 12)],
    ['parted by a row dragged below it', () => dragRows(5, 5, 13)],
    ['dragged into the data', () => dragRows(10, 10, 5)],
  ])('%s is refused at once', async (_, strike) => {
    f = await editWorkbook(client, withTotals())
    await strike()
    expect(f.messages).toEqual([t('appTableTotalsRow')])
    expect(f.state.editJournal.structuralOps.size).toBe(0)
  })

  it('stays with its table when a row of data goes or all is dragged, and the assistant is told', async () => {
    f = await editWorkbook(client, withTotals())
    const op = { op: 'delete_rows', sheetId: 'data', row: 10, count: 1 }
    const refused = { ok: false, reason: t('appTableTotalsRow') }
    expect(await f.runOps([op] as never)).toEqual(refused)
    await deleteRows(5, 5)
    await dragRows(1, 9, 13)
    expect(f.messages).toEqual([])
    const { parts } = await f.saved()
    expect(refOf(parts[tablePart(0)]!)).toBe('A4:B12')
  })
})

it('of a filtered table the assistant deletes the rows that are shown, as a person does', async () => {
  const strikes = [
    () => deleteRows(2, 10),
    () => f.runOps([{ op: 'delete_rows', sheetId: 'data', row: 2, count: 9 }] as never),
  ]
  for (const strike of strikes) {
    if (strike !== strikes[0]) f.dispose()
    f = await editWorkbook(client, withTable(), 0, { rows: true })
    const only = { op: 'set_filter_criteria', sheetId: 'data', column: 'A', values: ['50'] }
    await f.runOps([only] as never)
    await strike()
    expect(f.messages).toEqual([])
    expect(refOf((await f.saved()).parts[tablePart(0)]!)).toBe('A1:B9')
  }
})

describe("a deletion the save cannot write is refused at once: a file's table", () => {
  it.each([
    ['its header row', () => deleteRows(1, 1)],
    ['all its rows of data', () => deleteRows(2, 10)],
    ['all of it', () => deleteRows(1, 12)],
    ['all its columns', () => deleteColumns(0, 1)],
  ])('%s', async (_, strike) => {
    f = await editWorkbook(client, withTable())
    await strike()
    expect(f.messages).toEqual([t('appTableNeedsRows')])
    expect(onScreen()).toEqual(['A1:B10'])
    expect(f.state.editJournal.structuralOps.size).toBe(0)
  })

  it('the assistant is told so, and other lines go', async () => {
    f = await editWorkbook(client, withTable())
    const run = (op: object) => f.runOps([{ sheetId: 'data', count: 1, ...op }] as never)
    const refused = { ok: false, reason: t('appTableNeedsRows') }
    expect(await run({ op: 'delete_rows', row: 1 })).toEqual(refused)
    expect(await run({ op: 'delete_cols', column: 'A', count: 2 })).toEqual(refused)
    expect(await run({ op: 'delete_rows', row: 2, count: 8 })).toMatchObject({ ok: true })
    expect(onScreen()).toEqual(['A1:B2'])
    const { parts } = await f.saved()
    expect(refOf(parts[tablePart(0)]!)).toBe('A1:B2')
    expect(parts[SHEET]).toContain('<v>100</v>')
  })
})

it('inserted columns use the first free names in the grid, formulas and file through Undo and Redo', async () => {
  f = await editWorkbook(client, withTable())
  await insertColumn(1)
  f.worksheet.insertColumnsBefore(1, 2)
  const headers = () => {
    const [table] = f.runtime.univer
      .__getInjector()
      .get(TableManager)
      .getTablesBySubunitId(f.workbook.getId(), 'data')
    return [
      Array.from(
        { length: table!.getColumnsCount() },
        (_, i) => f.worksheet.getSheet().getCellRaw(0, i)?.v,
      ),
      f.worksheet.getRange(0, 0, 1, table!.getColumnsCount()).getValues()[0],
    ]
  }
  const names = ['Item', 'Column2', 'Column3', 'Column1', 'Amount']
  expect(headers()).toEqual([names, names])
  await f.command('univer.command.undo')
  const before = ['Item', 'Column1', 'Amount']
  expect(headers()).toEqual([before, before])
  await f.command('univer.command.redo')
  expect(headers()).toEqual([names, names])
  readsTable('Sales[Column2]')
  expect((await formulas()).file).toEqual(['SUM(Sales[Column2])', 'SUM(Sales[Column2])'])
  const { parts } = await f.saved()
  expect(
    [...parts[tablePart(0)]!.matchAll(/<tableColumn .*?name="([^"]+)"/g)].map((m) => m[1]),
  ).toEqual(names)
})

it('a session table fills only uniform calculated columns', async () => {
  await sessionTable()
  f.worksheet
    .getRange('A2:C5')
    .setValues(
      [2, 3, 4, 5].map((row) => [
        { v: row },
        { f: `=A${row}*2+$D$1` },
        { f: `=A${row}*${row === 5 ? 3 : 2}` },
      ]),
    )
  await f.command('sheet.command.insert-row-by-range', { range: rows(3, 3) })
  expect(f.worksheet.getRange('B3').getFormula()).toBe('=A3*2+$D$1')
  expect(f.worksheet.getRange('C3').getFormula()).toBe('')
  const { parts } = await f.saved()
  expect(parts[tablePart(0)]).toContain(
    '<calculatedColumnFormula>A2*2+$D$1</calculatedColumnFormula>',
  )
})
