// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// Cells moved in the grid and in the file: every conditional format and validation reads the same
// cells in both (docs/spec/editors/spreadsheet.md, What moves with rows and columns).
import { DataValidationModel } from '@univerjs/data-validation'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { applyStructuralOps } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { formatInFile } from '@gladoffice/xlsx-gateway/glad/format-origin'
import { areasOf, areaText, type Area } from '@gladoffice/xlsx-gateway/glad/move-references'
import {
  anyMove,
  changeLines,
  formatBook,
  gridRules,
  moveCells,
  type CellsMoved,
} from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { randomBelow } from './helpers/random-below'

afterEach(closeWorkbooks)

const SHEET = 'Sheet1'
type Live = Awaited<ReturnType<typeof liveWorkbook>>

const FORMATS: [string, string][] = [
  ['A5:A8', 'B5>$F$1'],
  ['B3:C6 F1:G2', 'B1="BAC"'],
  ['D10:D20', 'AND(D9<>D10,$A10<>"")'],
  ['H8 J2:K4', 'SUM(H$2:H2)>3'],
  ['E3:E12 E15:E18', 'COUNTIF($E$3:$E$18,E3)>1'],
]
const VALIDATIONS: [string, string][] = [
  ['A5:A8', 'B5>$F$1'],
  ['H8:H12 C3:C9', 'AND(H8>$J$1,H8<I9)'],
  ['L2:L30', 'COUNTIF(L$2:L2,L2)=1'],
]
const escaped = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const decoded = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')

const book = () =>
  formatBook(
    { F1: 10, B5: 1, B6: 20 },
    FORMATS.map(
      ([ranges, formula], at) =>
        `<conditionalFormatting sqref="${ranges}"><cfRule type="expression" dxfId="0" ` +
        `priority="${at + 1}"><formula>${escaped(formula)}</formula></cfRule></conditionalFormatting>`,
    ).join('') +
      `<dataValidations count="${VALIDATIONS.length}">` +
      VALIDATIONS.map(
        ([ranges, formula]) =>
          `<dataValidation type="custom" sqref="${ranges}"><formula1>${escaped(formula)}</formula1></dataValidation>`,
      ).join('') +
      '</dataValidations>',
  )

const inFile = (xml: string) =>
  [
    ...xml.matchAll(
      /<(conditionalFormatting)\b[^>]*sqref="([^"]*)"[\s\S]*?<formula>(.*?)<\/formula>/g,
    ),
    ...xml.matchAll(/<(dataValidation)\b[^>]*sqref="([^"]*)"[\s\S]*?<formula1>(.*?)<\/formula1>/g),
  ]
    .map(([, kind, ranges, text]) => {
      const list = areasOf(ranges!).map(areaText)
      return `${kind} ${(kind === 'dataValidation' ? list : list.sort()).join(' ')} ${decoded(text!)}`
    })
    .sort()

function inGrid(live: Live) {
  const formats = gridRules(live, SHEET)
  const { unitId, subUnitId } = live.at(SHEET)
  const injector = live.runtime.univer.__getInjector()
  const validations = injector.get(DataValidationModel).getRules(unitId, subUnitId)
  const texts = (ranges: readonly Area[]) => ranges.map(areaText)
  return [
    ...formats.map(({ ranges, rule }) => {
      const { value } = formatInFile(ranges, rule as unknown as Record<string, unknown>).rule
      return `conditionalFormatting ${texts(ranges).sort().join(' ')} ${String(value).slice(1)}`
    }),
    ...validations.map(
      ({ ranges, formula1 }) => `dataValidation ${texts(ranges).join(' ')} ${formula1!.slice(1)}`,
    ),
  ].sort()
}

const KINDS = ['insert-rows', 'insert-cols', 'remove-rows', 'remove-cols'] as const

for (const kind of KINDS)
  it(`${kind} changes the rules of the grid as those of the file`, async () => {
    const bytes = await book()
    const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!)
    const live = await liveWorkbook(bytes)
    expect(inGrid(live)).toEqual(inFile(xml))
    for (let index = 0; index < (kind.endsWith('rows') ? 21 : 13); index++) {
      const op = { kind, index, count: 1 + (index % 3) }
      expect(await changeLines(live, SHEET, op)).toBe(true)
      expect(inGrid(live), JSON.stringify(op)).toEqual(inFile(applyStructuralOps(xml, [op], SHEET)))
      await live.run('univer.command.undo')
      expect(inGrid(live), `undo ${JSON.stringify(op)}`).toEqual(inFile(xml))
    }
    await live.settle()
  }, 120_000)

for (const seed of [1, 2, 3, 4])
  it(`any order of them, of dragged rows, moved blocks, Undo and Redo does too (${seed})`, async () => {
    const bytes = await book()
    const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!)
    const live = await liveWorkbook(bytes)
    const pick = randomBelow(seed)
    let ops: CellsMoved[] = []
    let undone: typeof ops = []
    for (let step = 0; step < 25; step++) {
      const turn = pick(20)
      if (turn < 5 && ops.length > 0) {
        await live.run('univer.command.undo')
        undone.push(ops.pop()!)
      } else if (turn < 8 && undone.length > 0) {
        await live.run('univer.command.redo')
        ops.push(undone.pop()!)
      } else {
        const op = anyMove(pick, 24, 14)
        if (!(await moveCells(live, SHEET, op))) continue
        ops = [...ops, op]
        undone = []
      }
      const moved = applyStructuralOps(xml, ops, SHEET)
      expect(inGrid(live), JSON.stringify(ops)).toEqual(inFile(moved))
    }
    await live.settle()
  }, 120_000)

it('rows a filter hides stay where they are deleted around, and a column goes once', async () => {
  const bytes = await book()
  const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!)
  const live = await liveWorkbook(bytes)
  const sheet = live.sheet(SHEET)
  sheet
    .getRange('B4:B9')
    .createFilter()!
    .setColumnFilterCriteria(1, {
      colId: 0,
      filters: { filters: ['20'], blank: true },
    })
  await live.settle()
  const ops: CellsMoved[] = [
    { kind: 'remove-rows', index: 5, count: 1 },
    { kind: 'remove-rows', index: 3, count: 1 },
    { kind: 'remove-cols', index: 3, count: 1 },
  ]
  expect(await changeLines(live, SHEET, { kind: 'remove-rows', index: 3, count: 3 })).toBe(true)
  expect(await changeLines(live, SHEET, { kind: 'remove-cols', index: 3, count: 1 })).toBe(true)
  expect(live.state().editJournal.structuralOps.get(live.at(SHEET).subUnitId)).toEqual(ops)
  expect(inGrid(live)).toEqual(inFile(applyStructuralOps(xml, ops, SHEET)))
  await live.settle()
}, 60_000)

it('dragged rows move the rules of their own sheet after rows were deleted on another', async () => {
  const bytes = await book()
  const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!)
  const live = await liveWorkbook(bytes)
  await live.run('sheet.command.copy-sheet', live.at(SHEET))
  const copy = live.runtime.univerAPI
    .getActiveWorkbook()!
    .getSheets()
    .find((sheet) => sheet.getSheetName() !== SHEET)!
    .getSheetName()
  await changeLines(live, copy, { kind: 'remove-rows', index: 20, count: 1 })
  const op: CellsMoved = { kind: 'move-rows', index: 5, count: 2, before: 14 }
  expect(await moveCells(live, SHEET, op)).toBe(true)
  expect(inGrid(live)).toEqual(inFile(applyStructuralOps(xml, [op], SHEET)))
  await live.settle()
}, 60_000)
