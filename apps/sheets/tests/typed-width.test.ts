// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Typed width.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import {
  CellValueType,
  CommandType,
  ICommandService,
  toDisposable,
  type ICellData,
} from '@univerjs/core'
import { FontCache } from '@univerjs/engine-render'
import { AFTER_CELL_EDIT, SheetInterceptorService } from '@univerjs/sheets'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { setWorkbookMdw } from '../src/renderer/app-constants'
import { installTypedWidth } from '../src/renderer/typed-width'
import { createColumnData } from '../src/renderer/univer-sync/load'
import { workbookFileSchema } from '../src/shared/desktop-api'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { settle } from './ribbon-ops-harness'
import { loadXlsxEngine } from './xlsx-wasm-engine'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

const cache = FontCache as unknown as { _context: unknown }
beforeAll(() => {
  // seven pixels a character, as Calibri 11
  cache._context = { font: '', measureText: (text: string) => ({ width: text.length * 7 }) }
})
afterAll(() => {
  cache._context = undefined
})

const DEFAULT = 64
let f: Awaited<ReturnType<typeof editWorkbook>>
let installed: { dispose(): void }
beforeEach(async () => {
  f = await editWorkbook(client, madeWorkbook())
  f.worksheet.getSheet().getConfig().defaultColumnWidth = DEFAULT
  installed = installTypedWidth(f.runtime, () => false)
})
afterEach(() => {
  installed.dispose()
  f.dispose()
})

const width = (column: number) => f.worksheet.getSheet().getColumnWidth(column)
const date: ICellData = { v: 46_380, t: CellValueType.NUMBER, s: { n: { pattern: 'yyyy-mm-dd' } } }

/** Enters a cell as the cell editor does; `fill`: Ctrl+Enter over that many columns. */
async function type(row: number, column: number, cell: ICellData, fill = 1) {
  const cells = f.runtime.univer.__getInjector().get(SheetInterceptorService).writeCellInterceptor
  const value = cells.fetchThroughInterceptors(AFTER_CELL_EDIT)(cell, {
    worksheet: f.worksheet.getSheet(),
    row,
    col: column,
  } as never)
  const range = { startRow: row, endRow: row, startColumn: column, endColumn: column + fill - 1 }
  await f.command('sheet.command.set-range-values', { range, value })
}
const undo = async (redo = false) => {
  await f.runtime.univerAPI.executeCommand(`univer.command.${redo ? 'redo' : 'undo'}`)
  await settle()
}
const reopened = async () => {
  const opened = (await loadXlsxEngine()).open((await f.saved()).bytes, 'a.xlsx', 'en', undefined)
  const read = { ...(opened as object), sha256: '0'.repeat(64), readOnly: false }
  return workbookFileSchema.parse(read).sheets[0]!
}
const cols = async () =>
  /<cols>.*?<\/cols>/.exec((await f.saved()).parts['xl/worksheets/sheet1.xml']!)?.[0]

it('a typed date widens the column nobody set, in one Undo step with it', async () => {
  await type(11, 1, date)
  const grown = width(1)
  expect(grown).toBeGreaterThanOrEqual(75)
  expect(grown).toBeLessThan(90)
  expect(width(0)).toBe(DEFAULT)
  await undo()
  expect(width(1)).toBe(DEFAULT)
  expect(f.worksheet.getSheet().getCellRaw(11, 1)?.v).toBeUndefined()
  expect(await cols()).toBeUndefined()
  await undo(true)
  expect(width(1)).toBe(grown)
  // a longer one widens it again, a shorter one never narrows it
  await type(12, 1, { ...date, s: { n: { pattern: 'dddd, mmmm d, yyyy' } } })
  const wider = width(1)
  expect(wider).toBeGreaterThan(grown)
  await type(13, 1, date)
  expect(width(1)).toBe(wider)
  await undo()
  await undo()
  expect(width(1)).toBe(grown)
})

it.each([10, 0, -0.5])('a text read as a date at priority %f widens it', async (priority) => {
  const { writeCellInterceptor } = f.runtime.univer.__getInjector().get(SheetInterceptorService)
  writeCellInterceptor.intercept(AFTER_CELL_EDIT, {
    priority,
    handler: (cell, _context, next) => next({ ...cell, ...date }),
  })
  await type(11, 1, { v: '2026-12-24' })
  expect(width(1)).toBeGreaterThan(DEFAULT)
})

it('the format Univer sets beside the date counts', async () => {
  const injector = f.runtime.univer.__getInjector()
  const id = 'sheet.mutation.set.numfmt'
  const commands = injector.get(ICommandService)
  if (!commands.hasCommand(id))
    commands.registerCommand({ id, type: CommandType.MUTATION, handler: () => true })
  const params = {
    unitId: f.workbook.getId(),
    subUnitId: 'data',
    values: { 0: { ranges: [] } },
    refMap: { 0: { pattern: 'yyyy-mm-dd' } },
  }
  const reader = toDisposable(
    injector.get(SheetInterceptorService).interceptCommand({
      getMutations: ({ id: command }) =>
        command === 'sheet.command.set-range-values'
          ? { redos: [{ id, params }], undos: [] }
          : { redos: [], undos: [] },
    }),
  )
  await type(11, 1, { v: 46_380, t: CellValueType.NUMBER })
  reader.dispose()
  expect(width(1)).toBeGreaterThan(DEFAULT)
})

it('a long number widens it to eleven characters at most, decimals are rounded instead', async () => {
  await type(11, 0, { v: 12_345.678_901_2, t: CellValueType.NUMBER })
  expect(width(0)).toBe(DEFAULT)
  await type(11, 1, { v: 1_234_567_890, t: CellValueType.NUMBER })
  expect(width(1)).toBe(76)
  await type(11, 2, { v: 123_456_789_012_345, t: CellValueType.NUMBER })
  expect(width(2)).toBeCloseTo(82.67, 2)
})

it.each([5, 7, 8, 11])('what shows shows after reopening, digits of %i pixels', async (digit) => {
  setWorkbookMdw(digit)
  await type(11, 0, date)
  await type(11, 1, { v: 1_234_567_890, t: CellValueType.NUMBER })
  await type(11, 2, { v: 123_456_789_012_345, t: CellValueType.NUMBER })
  const shown = [0, 1, 2].map(width)
  const sheet = await reopened()
  setWorkbookMdw(digit)
  const read = createColumnData(sheet, [], 26)
  expect([0, 1, 2].map((column) => read[column]?.w ?? DEFAULT)).toEqual(shown)
  setWorkbookMdw(7)
})

it('a hidden column and a cell shrunk to its column stay as they are', async () => {
  f.worksheet.hideColumns(1)
  f.worksheet
    .getSheet()
    .getCellMatrix()
    .setValue(11, 2, { v: 1, custom: { shrinkToFit: true } })
  await settle()
  await type(11, 1, date)
  await type(11, 2, date)
  expect([width(1), width(2)]).toEqual([DEFAULT, DEFAULT])
  expect(await cols()).not.toContain('bestFit')
})

it('text, a formula and a paste leave it, and so does a column whose width was set', async () => {
  await type(11, 1, { v: 'a long text in this cell', t: CellValueType.STRING })
  await type(12, 1, { f: '=1234567890*1' })
  await f.command('sheet.command.set-range-values', {
    range: { startRow: 13, endRow: 13, startColumn: 1, endColumn: 1 },
    value: date,
  })
  expect(width(1)).toBe(DEFAULT)
  await type(14, 1, date)
  expect(width(1)).toBeGreaterThan(DEFAULT)
  f.worksheet.setColumnWidth(1, 40)
  await settle()
  await type(15, 1, date)
  expect(width(1)).toBe(40)
  expect(await cols()).not.toContain('bestFit')
})

it('Ctrl+Enter widens each filled column, a merged cell none', async () => {
  f.worksheet.getRange('C12:D12').merge()
  await settle()
  await type(11, 0, date, 3)
  expect([width(0) > DEFAULT, width(1) > DEFAULT, width(2)]).toEqual([true, true, DEFAULT])
})

it('the file says the width was fitted, and the reader hands that on', async () => {
  await type(11, 1, date)
  expect(await cols()).toMatch(
    /^<cols><col min="2" max="2" width="[\d.]+" customWidth="1" bestFit="1"\/><\/cols>$/,
  )
  const { w, custom } = createColumnData(await reopened(), [], 26)[1]!
  expect(w).toBe(width(1))
  expect(custom).toEqual({ fitted: w })
})
