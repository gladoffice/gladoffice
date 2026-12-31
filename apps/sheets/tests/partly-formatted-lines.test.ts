// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Cell writes, Line breaks: partly formatted text of an .xlsx.
import { BooleanNumber, WrapStrategy, type ICellData, type IDocumentData } from '@univerjs/core'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { createEditJournal, recordSetRangeValues, toSaveEdits } from '../src/renderer/edit-journal'
import { ownReplacements } from '../src/renderer/find-replaced-cells'
import { removeDuplicateRows } from '../src/renderer/remove-duplicates'
import { applyJournalOverlay } from '../src/renderer/univer-sync/worksheet-patch'
import { enterCell } from './helpers/enter-cell'
import { disposeGrids, liveGrid } from './helpers/live-grid'
import { loadXlsxEngine } from './xlsx-wasm-engine'

afterEach(disposeGrids)

/** A1: a bold "one", a line break, a plain "two"; the cell does not wrap. */
async function grid() {
  const parts = unzipSync(new Uint8Array(await blankXlsxBuffer('Sheet1')))
  const path = 'xl/worksheets/sheet1.xml'
  const runs = '<r><rPr><b/></rPr><t>one</t></r><r><t xml:space="preserve">\ntwo</t></r>'
  const row = `<row r="1"><c r="A1" t="inlineStr"><is>${runs}</is></c></row>`
  parts[path] = strToU8(strFromU8(parts[path]!).replace('</sheetData>', `${row}</sheetData>`))
  const engine = await loadXlsxEngine()
  const made = liveGrid(engine, engine.open(zipSync(parts), 'a.xlsx', 'en', undefined))
  const worksheet = made.sheet.getSheet()
  const raw = () => worksheet.getCellRaw(0, 0)
  const drawn = () => {
    const style = worksheet.getComposedCellStyle(0, 0)
    const model = worksheet.getCellDocumentModel(worksheet.getCell(0, 0), style)
    return model?.documentModel?.getBody()
  }
  /** what a save writes for the cell as it is now */
  const saved = () => {
    const journal = createEditJournal()
    recordSetRangeValues(journal, made.sheet.getSheetId(), { 0: { 0: raw()! } })
    const { value, rich } = toSaveEdits(journal)[0]!
    return { value, bold: rich?.filter((run) => run.bold).map((run) => run.text) }
  }
  return { ...made, raw, drawn, saved }
}

const append = (doc: IDocumentData) => {
  const body = doc.body!
  body.dataStream = body.dataStream.replace('two', 'two!')
  body.textRuns!.at(-1)!.ed += 1
  body.paragraphs!.at(-1)!.startIndex += 1
}

it('draws its lines on one line, and on their own once the cell wraps', async () => {
  const { sheet, drawn } = await grid()
  expect(drawn()?.dataStream).toBe('onetwo\r\n')
  expect(drawn()?.textRuns).toMatchObject([
    { st: 0, ed: 3, ts: { bl: BooleanNumber.TRUE } },
    { st: 3, ed: 6 },
  ])
  sheet.getRange('A1').setWrapStrategy(WrapStrategy.WRAP)
  expect(drawn()?.dataStream).toBe('one\rtwo\r\n')
})

it('an edit in the cell editor keeps the lines and the formatting', async () => {
  const made = await grid()
  expect((await enterCell(made, { type: append })).opened).toBe('one\rtwo\r\n')
  expect(made.saved()).toEqual({ value: 'one\ntwo!', bold: ['one'] })
  expect(made.raw()?.v).toBe('one\ntwo!')
  expect(made.drawn()?.dataStream).toBe('onetwo!\r\n')
  await made.runtime.univerAPI.undo()
  expect(made.saved()).toEqual({ value: 'one\ntwo', bold: ['one'] })

  // its window loaded again, with the edit laid over
  await enterCell(made, { type: append })
  const journal = createEditJournal()
  const range = { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
  recordSetRangeValues(journal, made.sheet.getSheetId(), { 0: { 0: made.raw()! } })
  applyJournalOverlay(made.sheet, journal, range)
  expect(made.drawn()?.dataStream).toBe('onetwo!\r\n')
})

it('Replace keeps the lines and the formatting', async () => {
  const made = await grid()
  type Replace = (...args: unknown[]) => ICellData
  const model: { _getReplacedCellData: Replace } = { _getReplacedCellData: () => ({}) }
  ownReplacements(model as never, { findString: 'two' } as never, false)
  const match = { range: { range: { startRow: 0, startColumn: 0 } }, isFormula: false }
  made.sheet
    .getRange('A1')
    .setValue(model._getReplacedCellData(match, made.sheet.getSheet(), false, 'two', '2'))
  expect(made.saved()).toEqual({ value: 'one\n2', bold: ['one'] })
  expect(made.raw()?.v).toBe('one\n2')
  expect(made.drawn()?.dataStream).toBe('one2\r\n')
})

it('an empty last line stays, and Remove Duplicates moves the lines but not how a number is shown', async () => {
  const made = await grid()
  const p = structuredClone(made.raw()!.p!)
  p.body!.dataStream = 'one\r\r\n'
  p.body!.paragraphs = [{ startIndex: 3 }, { startIndex: 4 }]
  p.body!.textRuns = [{ st: 0, ed: 3, ts: { bl: BooleanNumber.TRUE } }]
  made.sheet.getRange('A3').setValue({ v: 'one\n', p })
  made.sheet.getRange('A2').setValue({ v: 'one\ntwo', t: 1 })
  made.sheet.getRange('A4').setValue({ v: 12.3456, t: 2, p })
  expect(
    removeDuplicateRows(
      made.sheet,
      { startRow: 0, endRow: 3, startColumn: 0, endColumn: 0 },
      false,
    ),
  ).toBe(1)
  const journal = createEditJournal()
  const cells = made.sheet.getSheet()
  recordSetRangeValues(journal, made.sheet.getSheetId(), {
    1: { 0: cells.getCellRaw(1, 0)! },
    2: { 0: cells.getCellRaw(2, 0)! },
  })
  const [line, number] = toSaveEdits(journal)
  expect(line).toMatchObject({
    value: 'one\n',
    rich: [{ text: 'one', bold: true }, { text: '\n' }],
  })
  expect(number!.value).toBe(12.3456)
  expect(number!.rich).toBeUndefined()
})
