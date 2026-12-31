// SPDX-License-Identifier: Apache-2.0
// What moves the cells of a worksheet the save cannot rewrite whole is refused when asked for
// (docs/spec/editors/spreadsheet.md, Rows and columns in a worksheet over 64 MiB).
import { MAX_ENTRY_BYTES, XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
import { t } from '../src/renderer/i18n/locale'
import { subtotalFailure } from '../src/renderer/sheet-gates'
import { editWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { withTable } from './helpers/table-workbook'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
beforeEach(async () => {
  f = await editWorkbook(client, withTable())
})
afterEach(() => f.dispose())

const xmlBytes = (sourceXmlBytes: number) =>
  Object.assign(f.state.file.sheets[0]!, { sourceXmlBytes })
const area = (startRow: number, endRow: number, startColumn: number, endColumn: number) => ({
  startRow,
  endRow,
  startColumn,
  endColumn,
})
const row = area(20, 20, 0, 25)
const column = area(0, 199, 10, 10)
const insertRow = () =>
  f.command('sheet.command.insert-row-by-range', { range: { ...row, rangeType: 1 }, direction: 0 })

it('rows, columns and blocks of a worksheet over the part limit are refused at the command', async () => {
  xmlBytes(MAX_ENTRY_BYTES + 1)
  const commands: [string, object][] = [
    ['insert-row-by-range', { range: { ...row, rangeType: 1 }, direction: 0 }],
    ['remove-row-by-range', { range: { ...row, rangeType: 1 } }],
    ['insert-col-by-range', { range: { ...column, rangeType: 2 }, direction: 2 }],
    ['remove-col-by-range', { range: { ...column, rangeType: 2 } }],
    ['move-rows', { fromRange: row, toRange: area(25, 25, 0, 25), range: row }],
    ['move-range', { fromRange: area(20, 20, 0, 0), toRange: area(22, 22, 0, 0) }],
    ['insert-range-move-down', { range: area(20, 20, 0, 0) }],
    ['reorder-range', { range: area(20, 21, 0, 1), order: { 20: 21, 21: 20 } }],
  ]
  for (const [id, params] of commands) {
    f.messages.length = 0
    await f.command(`sheet.command.${id}`, params)
    expect([id, f.messages]).toEqual([id, [t('appSheetTooLargeForLines')]])
  }
  expect(f.state.editJournal.structuralOps.size).toBe(0)
  expect(subtotalFailure(f.state, 'data')?.messageKey).toBe('appSheetTooLargeForLines')
})

it('the assistant is told why, and still writes cells of such a worksheet', async () => {
  xmlBytes(MAX_ENTRY_BYTES + 1)
  const run = (op: object) => f.runOps([op] as never)
  const refused = { ok: false, reason: t('appSheetTooLargeForLines') }
  expect(await run({ op: 'insert_rows', sheetId: 'data', row: 21, count: 1 })).toEqual(refused)
  expect(await run({ op: 'delete_cols', sheetId: 'data', column: 'K', count: 1 })).toEqual(refused)
  // from the large worksheet to a small one
  const move = { op: 'move_range', sheetId: 'total', sourceSheetId: 'data' }
  expect(await run({ ...move, source: 'A21', target: 'C3' })).toEqual(refused)
  const cell = { op: 'set_cell', sheetId: 'data', address: 'D21', value: 7 }
  expect(await run(cell)).toMatchObject({ ok: true })
})

it('a worksheet at the limit takes a row, and so does a larger CSV, which is saved as text', async () => {
  const rows = f.worksheet.getMaxRows()
  xmlBytes(MAX_ENTRY_BYTES)
  await insertRow()
  expect(f.worksheet.getMaxRows()).toBe(rows + 1)
  xmlBytes(MAX_ENTRY_BYTES + 1)
  Object.assign(f.state.file, { name: 'cities.csv' })
  await insertRow()
  expect(f.worksheet.getMaxRows()).toBe(rows + 2)
  expect(f.messages).toEqual([])
})
