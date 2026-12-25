// SPDX-License-Identifier: Apache-2.0
// Rows and columns deleted, inserted or dragged across a table
// (docs/spec/editors/spreadsheet.md, Tables and their lines).
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { TableManager } from '@univerjs/preset-sheets-table'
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
  /** Drags whole rows before the row `to`. */
  const dragRows = (first: number, last: number, to: number) =>
    f.command('sheet.command.move-rows', {
      fromRange: rows(first, last),
      toRange: rows(to, to + last - first),
      range: rows(first, last),
    })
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
