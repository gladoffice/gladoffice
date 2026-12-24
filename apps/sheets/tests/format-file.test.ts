// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// The conditional formats nobody touched are the file's in the saved workbook too
// (docs/spec/editors/spreadsheet.md, Rules of the file).
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import {
  applyStructuralOps,
  type StructuralOp,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { applyAiConditionalFormat } from '../src/renderer/univer-sync/ai-apply'
import { changeLines, fileRules, formatBook, gridRules, painted } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

type Live = Awaited<ReturnType<typeof liveWorkbook>>
const SHEET = 'Sheet1'
const FIRST = 'xl/worksheets/sheet1.xml'

const block = (ranges: string, rule: string) =>
  `<conditionalFormatting sqref="${ranges}">${rule}</conditionalFormatting>`
// what the grid cannot show: a date rule, "contains" without its text, the borders of the style
const FORMATS =
  block(
    'A2:A9 C2:C9',
    '<cfRule type="expression" dxfId="0" priority="1" stopIfTrue="1"><formula>$B2&gt;$F$1</formula></cfRule>' +
      '<cfRule type="timePeriod" dxfId="1" priority="2" timePeriod="today"><formula>FLOOR(A2,1)=TODAY()</formula></cfRule>',
  ) +
  block(
    'E2:E9',
    '<cfRule type="containsText" dxfId="1" priority="3" operator="containsText">' +
      '<formula>NOT(ISERROR(SEARCH(E$1,E2)))</formula></cfRule>',
  ) +
  block(
    'B2:B9',
    '<cfRule type="dataBar" priority="5"><dataBar><cfvo type="min"/><cfvo type="max"/>' +
      '<color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"' +
      ' xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
      '<x14:id>{1F2E3D4C-0001-4A5B-8C7D-000000000001}</x14:id></ext></extLst></cfRule>',
  ) +
  '<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"' +
  ' xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
  '<x14:conditionalFormattings><x14:conditionalFormatting' +
  ' xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
  '<x14:cfRule type="dataBar" id="{1F2E3D4C-0001-4A5B-8C7D-000000000001}">' +
  '<x14:dataBar minLength="0" maxLength="100" gradient="0"><x14:cfvo type="autoMin"/>' +
  '<x14:cfvo type="autoMax"/></x14:dataBar></x14:cfRule><xm:sqref>B2:B9</xm:sqref>' +
  '</x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>'
const STYLES =
  '<dxfs count="2"><dxf><font><b/></font><border><left style="hair"><color theme="4"/></left></border></dxf>' +
  '<dxf><font><i/></font></dxf></dxfs>'

const open = async () =>
  liveWorkbook(
    await formatBook(
      { F1: 10, E1: 'x', B2: 1, B3: 20, B4: 1, B5: 20, B6: 1, B7: 20, B8: 1, B9: 20, E3: 'xy' },
      FORMATS,
      STYLES,
    ),
  )
const xmlOf = (bytes: Uint8Array, path = FIRST) => strFromU8(unzipSync(bytes)[path]!)
const original = async () =>
  xmlOf(await formatBook({ F1: 10, E1: 'x', B2: 1 }, FORMATS, STYLES)).replace(
    /<sheetData>.*<\/sheetData>/,
    '<sheetData></sheetData>',
  )
const moved = async (ops: StructuralOp[]) =>
  fileRules(applyStructuralOps(await original(), ops, SHEET))

const make = (live: Live, sheet = SHEET) =>
  applyAiConditionalFormat(live.sheet(sheet), {
    range: 'H2:H4',
    rule: { kind: 'number', operator: 'greaterThan', value: 5, format: { bold: true } },
  } as Parameters<typeof applyAiConditionalFormat>[1])
const madeRule = 'H2:H4 <cfRule type="cellIs" dxfId="2" operator="greaterThan"><formula>5</formula>'

const ruleOn = (live: Live, startColumn: number) =>
  gridRules(live, SHEET).find(({ ranges }) => ranges[0]!.startColumn === startColumn)!
const insertRow = (live: Live, index: number, sheet = SHEET) =>
  changeLines(live, sheet, { kind: 'insert-rows', index, count: 1 })

describe('the rules of the file', () => {
  it('stay as they are when one is made, which comes first', async () => {
    const live = await open()
    make(live)
    const xml = xmlOf(await live.save())
    const kept = fileRules(xml).filter((rule) => !rule.startsWith(madeRule))
    expect(kept).toEqual(await moved([]))
    const order = [...xml.matchAll(/<cfRule type="(\w+)"[^>]* priority="(\d+)"/g)]
      .sort(([, , a], [, , b]) => Number(a) - Number(b))
      .map(([, type]) => type)
    expect(order).toEqual(['cellIs', 'expression', 'timePeriod', 'containsText', 'dataBar'])
  }, 60_000)

  it('move with inserted and deleted lines, also those the grid does not show', async () => {
    const live = await open()
    await insertRow(live, 4)
    await changeLines(live, SHEET, { kind: 'remove-cols', index: 3, count: 1 })
    const shown = await painted(live, SHEET)
    const bytes = await live.save()
    expect(fileRules(xmlOf(bytes))).toEqual(
      await moved([
        { kind: 'insert-rows', index: 4, count: 1 },
        { kind: 'remove-cols', index: 3, count: 1 },
      ]),
    )
    expect(await painted(await liveWorkbook(bytes), SHEET)).toEqual(shown)
  }, 60_000)

  it('go only when they are deleted, a data bar with its part in the extension list', async () => {
    const live = await open()
    live.sheet(SHEET).deleteConditionalFormattingRule(ruleOn(live, 1).cfId)
    const xml = xmlOf(await live.save())
    expect(fileRules(xml)).toEqual((await moved([])).filter((rule) => !rule.includes('dataBar')))
    expect(xml).not.toContain('<extLst')
  }, 60_000)

  it('keep the style of the file when their cells are changed, as in the dialog', async () => {
    const live = await open()
    const { cfId, rule, stopIfTrue } = ruleOn(live, 0)
    const { origin: _, ...content } = rule as typeof rule & { origin?: unknown }
    const ranges = [{ startRow: 3, endRow: 6, startColumn: 0, endColumn: 0 }]
    live.sheet(SHEET).setConditionalFormattingRule(cfId, {
      cfId,
      ranges,
      stopIfTrue,
      rule: content as typeof rule,
    })
    const saved = fileRules(xmlOf(await live.save()))
    const before = await moved([])
    expect(saved.filter((entry) => !before.includes(entry))).toEqual([
      'A4:A7 <cfRule type="expression" dxfId="0" stopIfTrue="1"><formula>$B4&gt;$F$1</formula></cfRule>',
    ])
    expect(before.filter((entry) => !saved.includes(entry))).toHaveLength(1)
  }, 60_000)

  it('are the same in a second save, and after Undo in a third', async () => {
    const live = await open()
    await insertRow(live, 4)
    make(live)
    for (let time = 0; time < 2; time++)
      expect(fileRules(xmlOf(await live.save())).filter((r) => !r.startsWith(madeRule))).toEqual(
        await moved([{ kind: 'insert-rows', index: 4, count: 1 }]),
      )
    await live.run('univer.command.undo')
    await live.run('univer.command.undo')
    expect(fileRules(xmlOf(await live.save()))).toEqual(await moved([]))
  }, 60_000)

  it('stay in a copy of the sheet, a renamed one, and beside a deleted one', async () => {
    const live = await open()
    await insertRow(live, 4)
    await live.run('sheet.command.copy-sheet', live.at(SHEET))
    const book = live.runtime.univerAPI.getActiveWorkbook()!
    const copy = book.getSheets().find((sheet) => sheet.getSheetName() !== SHEET)!
    await insertRow(live, 6, copy.getSheetName())
    make(live, copy.getSheetName())
    book.getSheetByName(SHEET)!.setName('Renamed')
    const once: StructuralOp = { kind: 'insert-rows', index: 4, count: 1 }
    const twice: StructuralOp = { kind: 'insert-rows', index: 6, count: 1 }
    const sheets = (bytes: Uint8Array) =>
      Object.keys(unzipSync(bytes))
        .filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
        .sort()
        .map((path) => fileRules(xmlOf(bytes, path)).filter((rule) => !rule.startsWith(madeRule)))
    expect(sheets(await live.save())).toEqual([await moved([once]), await moved([once, twice])])
    await live.run('sheet.command.remove-sheet', live.at('Renamed'))
    expect(sheets(await live.save())).toEqual([await moved([once, twice])])
  }, 90_000)
})
