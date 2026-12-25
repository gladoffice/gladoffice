// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Operations that move cells, undone and redone: the save replays them in the order they stand in
// on the screen (docs/spec/editors/spreadsheet.md, Moved references).
import { afterEach, expect, it } from 'vitest'
import { formatBook } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

const cells = Object.fromEntries(
  Array.from({ length: 12 }, (_, row) =>
    ['A', 'B', 'C'].map((c, column) => [`${c}${row + 1}`, 100 + row * 3 + column]),
  ).flat(),
)
type Live = Awaited<ReturnType<typeof liveWorkbook>>
const rows = (startRow: number, count: number) => ({
  startRow,
  endRow: startRow + count - 1,
  startColumn: 0,
  endColumn: 2,
})
const lines = (startRow: number, count: number) => ({ ...rows(startRow, count), rangeType: 1 })
const copyOf = (live: Live) =>
  live.runtime.univerAPI.getActiveWorkbook()!.getSheets()[1]!.getSheetId()
const steps = {
  'insert rows': (live: Live) => [
    'sheet.command.insert-row-by-range',
    { ...live.at('Sheet1'), range: lines(2, 2), direction: 0 },
  ],
  'delete rows': (live: Live) => [
    'sheet.command.remove-row-by-range',
    { ...live.at('Sheet1'), range: lines(2, 2) },
  ],
  'cut a row': (live: Live) => {
    const { unitId, subUnitId } = live.at('Sheet1')
    return [
      'sheet.command.move-range',
      {
        unitId,
        fromRange: rows(5, 1),
        toRange: rows(15, 1),
        fromSubUnitId: subUnitId,
        toSubUnitId: subUnitId,
      },
    ]
  },
  'copy the sheet': (live: Live) => ['sheet.command.copy-sheet', live.at('Sheet1')],
  'insert rows in the copy': (live: Live) => [
    'sheet.command.insert-row-by-range',
    { ...live.at('Sheet1'), subUnitId: copyOf(live), range: lines(2, 2), direction: 0 },
  ],
  'cut a row into the copy': (live: Live) => {
    const { unitId, subUnitId } = live.at('Sheet1')
    return [
      'sheet.command.move-range',
      {
        unitId,
        fromRange: rows(5, 1),
        toRange: rows(15, 1),
        fromSubUnitId: subUnitId,
        toSubUnitId: copyOf(live),
      },
    ]
  },
  'copy the copy': (live: Live) => [
    'sheet.command.copy-sheet',
    { ...live.at('Sheet1'), subUnitId: copyOf(live) },
  ],
} satisfies Record<string, (live: Live) => (string | object)[]>
type Step = keyof typeof steps

const shown = (live: Live) =>
  live.runtime.univerAPI
    .getActiveWorkbook()!
    .getSheets()
    .map((sheet) => sheet.getRange('A1:C20').getValues())

it.each<Step[]>([
  ['insert rows', 'cut a row'],
  ['delete rows', 'cut a row'],
  ['cut a row', 'insert rows'],
  ['insert rows', 'cut a row', 'copy the sheet'],
  ['cut a row', 'insert rows', 'copy the sheet'],
  ['copy the sheet', 'insert rows in the copy', 'cut a row into the copy'],
  ['copy the sheet', 'cut a row into the copy', 'insert rows in the copy', 'copy the copy'],
])(
  '%s, then %s, undone and redone: the file has the cells of the screen (%#)',
  async (...done) => {
    const live = await liveWorkbook(await formatBook(cells, ''))
    const before = shown(live)
    for (const step of done) {
      const [id, params] = steps[step](live)
      expect(await live.run(id as string, params as object)).toBe(true)
    }
    await live.settle()
    const wanted = shown(live)
    expect(wanted).not.toEqual(before)
    for (const command of ['undo', 'redo'])
      for (const _ of done) expect(await live.run(`univer.command.${command}`)).toBe(true)
    await live.settle()
    expect(shown(live)).toEqual(wanted)
    const again = await liveWorkbook(await live.save(), 'again.xlsx')
    expect(shown(again)).toEqual(wanted)
  },
  60_000,
)
