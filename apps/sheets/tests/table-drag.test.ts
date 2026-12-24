// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Moved blocks: a table dragged whole goes along on the
// screen and in the file; a part of one stays, and no table lands on another.
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { TableManager } from '@univerjs/preset-sheets-table'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { editWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { withTable } from './helpers/table-workbook'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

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
      const names = table.toJSON().columns.map((column) => column.displayName)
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
})
