// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, CSV and TSV Save: cells cut and pasted in a file of which the
// grid has only the rows near the screen.
import { afterEach, expect, it, vi } from 'vitest'
import { recordBulkConstantFill } from '../src/renderer/edit-journal'
import { t } from '../src/renderer/i18n/locale'
import { journalSuppression } from '../src/renderer/univer-state'
import { textRequest } from '../src/web/text-save'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(async () => {
  await closeWorkbooks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const ROWS = 60_000
const rowsOf = (line: (row: number) => string) =>
  Array.from({ length: ROWS }, (_, at) => line(at + 1))

async function largeFile(text: string) {
  const live = await liveWorkbook(new TextEncoder().encode(text), 'rows.csv')
  const book = live.runtime.univerAPI.getActiveWorkbook()!
  const sheet = book.getActiveSheet()
  const save = async () => {
    const context = {
      univerRef: { current: live.runtime },
      lazyWorkbookRef: { current: live.state() },
      setMessage() {},
    }
    const saved = await textRequest(context, 'csv', text, vi.fn())
    return typeof saved === 'string' ? saved : saved!.content
  }
  return {
    ...live,
    book,
    sheet,
    /** The text of a CSV save, or why there is none. */
    save,
    /** Fails with the first wrong lines: a whole file is too long for a message. */
    async savesAs(lines: readonly string[], end = '\n') {
      const saved = (await save()).split(end)
      const wrong = saved.flatMap((line, at) =>
        line === lines[at] ? [] : [{ row: at + 1, line, expected: lines[at] }],
      )
      expect(wrong.slice(0, 5)).toEqual([])
      expect(saved).toHaveLength(lines.length)
    },
    async cut(from: string, to: string, source = sheet, target = sheet) {
      book.setActiveSheet(source)
      source.setActiveRange(source.getRange(from))
      await live.clipboard.cut!()
      book.setActiveSheet(target)
      target.setActiveRange(target.getRange(to))
      const cache = live.clipboard.copyContentCache!() as unknown as { getLastCopyId(): string }
      expect(await live.clipboard.pasteByCopyId!(cache.getLastCopyId())).toBe(true)
      book.setActiveSheet(sheet)
      await live.settle()
    },
  }
}

it('cells cut and pasted in a file too large to load in full keep their text', async () => {
  const lines = rowsOf((row) => `00${row},1.50,"x",2024-01-05,$2.00`)
  lines[6] = '007,short'
  const { sheet, state, cut, savesAs, settle, run } = await largeFile(lines.join('\r\n'))

  // over other cells, and one of them edited before
  sheet.getRange('B3').setValue(7)
  const before = [...lines]
  before[2] = '003,7,"x",2024-01-05,$2.00'
  await cut('A3:C4', 'C10')
  lines[2] = ',,,2024-01-05,$2.00'
  lines[3] = ',,,2024-01-05,$2.00'
  lines[9] = '0010,1.50,003,7,"x"'
  lines[10] = '0011,1.50,004,1.50,"x"'
  await savesAs(lines, '\r\n')
  // a second save, and one after Undo and Redo
  await savesAs(lines, '\r\n')
  await run('univer.command.undo')
  await settle()
  await savesAs(before, '\r\n')
  await run('univer.command.redo')
  await settle()
  await savesAs(lines, '\r\n')

  // one row down, onto a part of itself; past the last column; from a short row
  await cut('A20:B21', 'A21')
  lines[19] = ',,"x",2024-01-05,$2.00'
  lines[20] = '0020,1.50,"x",2024-01-05,$2.00'
  lines[21] = '0021,1.50,"x",2024-01-05,$2.00'
  await cut('D30', 'G30')
  lines[29] = '0030,1.50,"x",,$2.00,,2024-01-05'
  await cut('B7:C7', 'B31')
  lines[6] = '007,'
  lines[30] = '0031,short,,2024-01-05,$2.00'
  await savesAs(lines, '\r\n')

  // lines taken out and put in around it, and an edit of a moved cell
  sheet.deleteRow(4)
  sheet.insertRowBefore(0)
  sheet.deleteColumn(1)
  await settle()
  sheet.getRange('B10').setValue('new')
  lines.splice(4, 1)
  lines.unshift(',,,,,,')
  const without = lines.map((line) => line.replace(/^([^,]*),[^,]*/, '$1'))
  without[9] = without[9]!.replace(',003,', ',new,')
  await savesAs(without, '\r\n')
  expect(state().flags.preloadComplete).toBe(false)
}, 240_000)

it('a filled area beside cells that were cut keeps its formats', async () => {
  const lines = rowsOf((row) => `${row},$1.50,x,y,z`)
  const { sheet, state, cut, savesAs } = await largeFile(lines.join('\n'))
  const sheetId = sheet.getSheetId()
  recordBulkConstantFill(state().editJournal, {
    ...{ sheetId, value: 2 as never },
    ...{ startRow: 1, endRow: ROWS - 1, startColumn: 1, endColumn: 1 },
  })
  // as range-fill.ts does with the rows the grid has
  const { endRow } = state().loadedRanges.get(sheetId)!
  expect(endRow).toBeLessThan(ROWS - 1)
  journalSuppression.active = true
  sheet.getRange(1, 1, endRow, 1).setValues(Array.from({ length: endRow }, () => [{ v: 2 }]))
  journalSuppression.active = false
  await cut('C3', 'D4')
  const filled = lines.map((line, at) => (at ? line.replace('$1.50', '$2.00') : line))
  filled[2] = '3,$2.00,,y,z'
  filled[3] = '4,$2.00,x,x,z'
  await savesAs(filled)
}, 240_000)

it('a file too large to load in full is saved after widths, hidden lines and merges', async () => {
  const lines = rowsOf((row) => `${row},1.50,x,y,z`)
  const { sheet, state, savesAs, settle } = await largeFile(lines.join('\n'))
  sheet.setColumnWidth(1, 200)
  sheet.setRowHeight(3, 60)
  sheet.hideColumns(2)
  sheet.hideRows(5)
  sheet.getRange('B10:C10').merge()
  sheet.getRange('B2').setValue(7)
  // most of them not in the grid
  sheet.getRange(20, 3, ROWS - 30, 1).merge()
  await settle()
  const kinds = state()
    .editJournal.structuralOps.get(sheet.getSheetId())!
    .map(({ kind }) => kind)
  expect(new Set(kinds)).toEqual(
    new Set(['set-col-size', 'set-row-size', 'set-cols-hidden', 'set-rows-hidden', 'merge-cells']),
  )
  lines[1] = '2,7,x,y,z'
  lines[9] = '10,1.50,,y,z'
  for (let row = 21; row < ROWS - 10; row++) lines[row] = lines[row]!.replace('y', '')
  await savesAs(lines)
}, 240_000)

it.each(['to', 'from'])(
  'cells cut %s another sheet leave a file too large to load in full unsaved as CSV',
  async (way) => {
    const { book, sheet, cut, save } = await largeFile(
      rowsOf((row) => `${row},1.50,x,y,z`).join('\n'),
    )
    const other = book.insertSheet('Other')
    other.getRange('A1').setValue('here')
    // B1 is blank, which no edit tells
    await (way === 'to' ? cut('A3:B3', 'A1', sheet, other) : cut('A1:B1', 'A3', other, sheet))
    expect(await save()).toBe(t('appCsvExportTooLarge'))
  },
  240_000,
)
