// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A copied sheet, and a deleted one that Undo brings back, have every row of the file from the
// start (docs/spec/editors/spreadsheet.md, Moved references).
import { afterEach, expect, it } from 'vitest'
import { formatBook } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

const ROWS = 3000
const cells = Object.fromEntries(
  Array.from({ length: ROWS }, (_, row) =>
    ['A', 'B', 'C'].map((c) => [`${c}${row + 1}`, row]),
  ).flat(),
)
const COPY = 'sheet.command.copy-sheet'

it('a sheet copied while the workbook loads has all its cells at once', async () => {
  const live = await liveWorkbook(
    await formatBook(cells, ''),
    'long.xlsx',
    async ({ univerAPI }) => {
      const book = univerAPI.getActiveWorkbook()!
      expect(book.getActiveSheet().getRange('A2900').getValue()).toBeNull()
      await univerAPI.executeCommand(COPY).catch(() => {})
      expect(book.getSheets()).toHaveLength(1)
    },
  )
  const book = live.runtime.univerAPI.getActiveWorkbook()!
  await live.settle()
  await live.run(COPY, live.at('Sheet1'))
  const last = book.getSheets().map((sheet) => sheet.getRange(`C${ROWS}`).getValue())
  expect(last).toEqual([ROWS - 1, ROWS - 1, ROWS - 1])
  expect(live.edits()).toEqual([])
}, 60_000)

it('a sheet deleted while the workbook loads comes back whole', async () => {
  const live = await liveWorkbook(
    await formatBook(cells, ''),
    'long.xlsx',
    async ({ univerAPI }) => {
      const book = univerAPI.getActiveWorkbook()!
      const [sheet] = book.getSheets()
      await univerAPI.executeCommand('sheet.command.insert-sheet', { unitId: book.getId() })
      const at = { unitId: book.getId(), subUnitId: sheet!.getSheetId() }
      await univerAPI.executeCommand('sheet.command.remove-sheet', at).catch(() => {})
    },
  )
  const book = live.runtime.univerAPI.getActiveWorkbook()!
  await live.settle()
  expect(book.getSheets()).toHaveLength(1)
  await live.run('univer.command.undo')
  expect(live.sheet('Sheet1').getRange(`C${ROWS}`).getValue()).toBe(ROWS - 1)
}, 60_000)
