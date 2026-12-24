// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// Conditional formats of an opened workbook (docs/spec/editors/spreadsheet.md, Formats of
// several ranges): each cell is judged by its own cells, wherever the rule is put.
import { Direction, RANGE_TYPE } from '@univerjs/core'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { applyAiConditionalFormat } from '../src/renderer/univer-sync/ai-apply'
import {
  addFormatPaste,
  formatBook,
  paintFormat,
  painted,
  savedFormats,
} from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { sheetClipboard } from './helpers/sheet-clipboard'

afterEach(closeWorkbooks)

type Live = Awaited<ReturnType<typeof liveWorkbook>>
const SHEET = 'Sheet1'
const block = (ranges: string, rule: string) =>
  `<conditionalFormatting sqref="${ranges}">${rule}</conditionalFormatting>`
const formula = (text: string, priority = 1) =>
  `<cfRule type="expression" dxfId="0" priority="${priority}"><formula>${text}</formula></cfRule>`

const cellsOf = async (live: Live, sheet = SHEET) => Object.keys(await painted(live, sheet)).sort()

/** Insert or delete one row or column, by its place from 0. */
async function line(live: Live, does: 'insert' | 'remove', axis: 'row' | 'col', at: number) {
  const { unitId, subUnitId } = live.at(SHEET)
  const grid = live.sheet(SHEET).getSheet()
  const [rows, columns] = [grid.getRowCount(), grid.getColumnCount()]
  const range =
    axis === 'row'
      ? { startRow: at, endRow: at, startColumn: 0, endColumn: columns - 1 }
      : { startRow: 0, endRow: rows - 1, startColumn: at, endColumn: at }
  const rangeType = axis === 'row' ? RANGE_TYPE.ROW : RANGE_TYPE.COLUMN
  const direction = axis === 'row' ? Direction.UP : Direction.LEFT
  const done = await live.run(`sheet.command.${does}-${axis}`, {
    unitId,
    subUnitId,
    range: { ...range, rangeType },
    ...(does === 'insert' ? { direction } : {}),
  })
  expect(done).toBe(true)
}

const select = (live: Live, a1: string, sheet = SHEET) => {
  const target = live.sheet(sheet)
  live.runtime.univerAPI.getActiveWorkbook()!.setActiveSheet(target)
  target.getRange(a1).activate()
}

async function paste(live: Live, from: string, to: string) {
  const injector = live.runtime.univer.__getInjector()
  const clipboard = sheetClipboard(injector, () => live.sheet(SHEET).getSheet())
  addFormatPaste(live, clipboard)
  select(live, from)
  await clipboard.copy!()
  select(live, to)
  const cache = clipboard.copyContentCache!() as { getLastCopyId(): string }
  expect(await clipboard.pasteByCopyId!(cache.getLastCopyId())).toBe(true)
}

/** The grid of the saved file paints what this one paints; the file's formats are given back. */
async function savesWhatItShows(live: Live, sheets = [SHEET]) {
  const shown = []
  for (const sheet of sheets) shown.push(await painted(live, sheet))
  const bytes = await live.save()
  const again = await liveWorkbook(bytes)
  for (const [at, sheet] of sheets.entries()) expect(await painted(again, sheet)).toEqual(shown[at])
  return bytes
}

describe('a rule of several ranges, the topmost not the first', () => {
  const RANGES = 'B3:C6 F1:G2'
  const cells = { B5: 'BAC', G2: 'BAC', J5: 'BAC', K2: 'BAC', H1: 'BAC' }
  for (const [name, does, axis, at, expected] of [
    ['a row above it', 'insert', 'row', 0, ['B6', 'G3']],
    ['a row inside one range', 'insert', 'row', 3, ['B6', 'G2']],
    ['a column before it', 'insert', 'col', 0, ['C5', 'H2']],
    ['a column between its ranges', 'insert', 'col', 3, ['B5', 'H2']],
    ['its first row', 'remove', 'row', 0, ['B4', 'G1']],
    ['a row with a painted cell', 'remove', 'row', 4, ['G2']],
    ['a column before it', 'remove', 'col', 0, ['A5', 'F2']],
    ['a column of its topmost range', 'remove', 'col', 5, ['B5', 'F2']],
  ] as const)
    it(`paints the same cells after ${does} of ${name}`, async () => {
      const live = await liveWorkbook(
        await formatBook(cells, block(RANGES, formula('B1=&quot;BAC&quot;'))),
      )
      expect(await cellsOf(live)).toEqual(['B5', 'G2'])
      await line(live, does, axis, at)
      expect(await cellsOf(live)).toEqual(expected)
      expect(savedFormats(await savesWhatItShows(live)).join('')).not.toContain('#REF!')
      await live.run('univer.command.undo')
      expect(await cellsOf(live)).toEqual(['B5', 'G2'])
    }, 60_000)
})

describe('a rule among inserted and deleted lines', () => {
  // A5:A8 is bold where column B has more than F1
  const cells = { F1: 10, B4: 20, B5: 1, B6: 20, B7: 1, B8: 20, B9: 20 }
  const THRESHOLD = block('A5:A8', formula('B5&gt;$F$1'))
  for (const [name, does, axis, at, expected, saved] of [
    ['a row above its first', 'insert', 'row', 4, ['A7', 'A9'], 'A6:A9 B6&gt;$F$1'],
    ['a row among its own', 'insert', 'row', 6, ['A6', 'A9'], 'A5:A9 B5&gt;$F$1'],
    ['a row below its last', 'insert', 'row', 8, ['A6', 'A8'], 'A5:A8 B5&gt;$F$1'],
    ['its first row', 'remove', 'row', 4, ['A5', 'A7'], 'A5:A7 B5&gt;$F$1'],
    [
      'a column before the cell it compares with',
      'insert',
      'col',
      3,
      ['A6', 'A8'],
      'A5:A8 B5&gt;$G$1',
    ],
    ['the column it reads', 'remove', 'col', 1, [], 'A5:A8 #REF!&gt;$E$1'],
  ] as const)
    it(`reads the same cells after ${does} of ${name}`, async () => {
      const live = await liveWorkbook(await formatBook(cells, THRESHOLD))
      expect(await cellsOf(live)).toEqual(['A6', 'A8'])
      await line(live, does, axis, at)
      expect(await cellsOf(live)).toEqual(expected)
      const [only, ...more] = savedFormats(await savesWhatItShows(live))
      expect(more).toEqual([])
      const [, ranges, text] = /sqref="(.*?)".*<formula>(.*)<\/formula>/.exec(only!)!
      expect(`${ranges} ${text}`).toBe(saved)
      await live.run('univer.command.undo')
      expect(await cellsOf(live)).toEqual(['A6', 'A8'])
    }, 60_000)

  it('keeps the rows a filter hides when the ones around them are deleted', async () => {
    const live = await liveWorkbook(await formatBook(cells, THRESHOLD))
    const sheet = live.sheet(SHEET).getSheet()
    const filtered = sheet.getRowFiltered.bind(sheet)
    sheet.getRowFiltered = (row) => row === 5 || filtered(row)
    const { unitId, subUnitId } = live.at(SHEET)
    const range = { startRow: 4, endRow: 6, startColumn: 0, endColumn: 15 }
    await live.run('sheet.command.remove-row', { unitId, subUnitId, range })
    sheet.getRowFiltered = filtered
    expect(await cellsOf(live)).toEqual(['A5', 'A6'])
  }, 60_000)

  it('moves a validation likewise', async () => {
    const rule =
      '<dataValidations count="1"><dataValidation type="custom" sqref="A5:A8">' +
      '<formula1>B5&gt;$F$1</formula1></dataValidation></dataValidations>'
    const live = await liveWorkbook(await formatBook(cells, rule))
    await line(live, 'insert', 'row', 6)
    await line(live, 'insert', 'col', 3)
    const xml = strFromU8(unzipSync(await live.save())['xl/worksheets/sheet1.xml']!)
    expect(xml.match(/<dataValidation /g)).toHaveLength(1)
    expect(xml).toMatch(/sqref="A5:A9"[^>]*><formula1>B5&gt;\$G\$1</)
  }, 60_000)
})

describe('a rule that gets or loses cells', () => {
  // A5:A8 is bold where column B has more than 10
  const cells = { B2: 20, B3: 1, B4: 20, B5: 1, B6: 20, B7: 1, B8: 20, B10: 20 }
  const open = async (formats = block('A5:A8', formula('B5&gt;10'))) => {
    const live = await liveWorkbook(await formatBook(cells, formats))
    return live
  }
  const cases: [string, (live: Live) => Promise<unknown>, string[]][] = [
    ['a paste above it', (live) => paste(live, 'A5', 'A2'), ['A2', 'A6', 'A8']],
    [
      'a fill upwards',
      (live) =>
        live.run('sheet.command.auto-fill', {
          sourceRange: parseRange('A5:A8'),
          targetRange: parseRange('A2:A8'),
          applyType: 'ONLY_FORMAT',
        }),
      ['A2', 'A4', 'A6', 'A8'],
    ],
    [
      'the format painter above it',
      async (live) => {
        select(live, 'A5:A6')
        paintFormat(live, SHEET, parseRange('A2:A3'))
      },
      ['A2', 'A6', 'A8'],
    ],
    [
      'Clear on its first cells',
      async (live) => {
        select(live, 'A5:A7')
        await live.run('sheet.command.clear-selection-format')
      },
      ['A8'],
    ],
  ]
  for (const [name, change, expected] of cases)
    it(`judges each cell by its own row after ${name}`, async () => {
      const live = await open()
      expect(await cellsOf(live)).toEqual(['A6', 'A8'])
      select(live, 'A1')
      await change(live)
      expect(await cellsOf(live)).toEqual(expected)
      await savesWhatItShows(live)
      await live.run('univer.command.undo')
      expect(await cellsOf(live)).toEqual(['A6', 'A8'])
      await live.run('univer.command.redo')
      expect(await cellsOf(live)).toEqual(expected)
    }, 60_000)

  it('is told from a rule whose formula reads the same for another cell', async () => {
    const live = await open(
      block('A5:A8', formula('B5&gt;10', 1)) + block('C5:C8', formula('B5&gt;10', 2)),
    )
    await paste(live, 'C5', 'C2')
    expect(await cellsOf(live)).toEqual(['A6', 'A8', 'C2', 'C6', 'C8'])
    await savesWhatItShows(live)
  }, 60_000)

  it('goes to another sheet with the format painter, and to a copy of its sheet', async () => {
    const live = await open()
    await live.run('sheet.command.insert-sheet')
    const [, other] = live.runtime.univerAPI.getActiveWorkbook()!.getSheets()
    const name = other!.getSheetName()
    other!.getRange('B1:B4').setValues([[1], [20], [1], [20]])
    select(live, 'A5:A8')
    paintFormat(live, name, parseRange('A1:A4'))
    expect(await cellsOf(live, name)).toEqual(['A2', 'A4'])
    await live.run('sheet.command.copy-sheet', live.at(SHEET))
    const copy = live.runtime.univerAPI
      .getActiveWorkbook()!
      .getSheets()
      .map((sheet) => sheet.getSheetName())
      .find((title) => title !== SHEET && title !== name)!
    expect(await cellsOf(live, copy)).toEqual(['A6', 'A8'])
    await savesWhatItShows(live, [SHEET, name, copy])
  }, 60_000)
})

it('"blank" and "not blank" are Excel\'s own, for which spaces are blank', async () => {
  const blank = (type: string, sign: string, priority: number) =>
    `<cfRule type="${type}" dxfId="0" priority="${priority}"><formula>LEN(TRIM(A1))${sign}0</formula></cfRule>`
  const live = await liveWorkbook(
    await formatBook(
      { A1: 'a', A2: '  ', B1: 'a', B2: '  ' },
      block('A1:A3', blank('notContainsBlanks', '&gt;', 1)) +
        block('B1:B3', blank('containsBlanks', '=', 2).replace('A1', 'B1')),
    ),
  )
  expect(await cellsOf(live)).toEqual(['A1', 'B2', 'B3'])
  for (const [range, isBlank] of [
    ['A5:A6', true],
    ['B5:B6', false],
  ] as const)
    applyAiConditionalFormat(live.sheet(SHEET), {
      range,
      rule: { kind: 'blank', blank: isBlank, format: { bold: true } },
    } as Parameters<typeof applyAiConditionalFormat>[1])
  expect(await cellsOf(live)).toEqual(['A1', 'A5', 'A6', 'B2', 'B3'])
  const saved = savedFormats(await savesWhatItShows(live)).join('')
  const rules = saved.matchAll(/type="(\w+)"[^>]*><formula>(.*?)</g)
  expect([...rules].map(([, type, formula]) => `${type} ${formula}`).sort()).toEqual([
    'containsBlanks LEN(TRIM(A5))=0',
    'containsBlanks LEN(TRIM(B1))=0',
    'notContainsBlanks LEN(TRIM(A1))&gt;0',
    'notContainsBlanks LEN(TRIM(B5))&gt;0',
  ])
}, 60_000)
