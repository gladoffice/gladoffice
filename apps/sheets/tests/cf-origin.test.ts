// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
import { ConditionalFormattingViewModel } from '@univerjs/preset-sheets-conditional-formatting'
import { FConditionalFormattingBuilder } from '@univerjs/sheets-conditional-formatting/facade'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { applyCfRules } from '@gladoffice/xlsx-gateway/gateway/xlsx-cf'
import { formatInGrid } from '@gladoffice/xlsx-gateway/glad/format-origin'
import { settleConditionalFormats } from '../src/renderer/cf-settle'
import { buildConditionalRule } from '../src/renderer/univer-sync'
import { EXCEL_FORMAT_RULES } from './helpers/excel-format-rules'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

const areas = (ranges: string) => ranges.split(' ').map(parseRange)
/** The topmost first, then the leftmost: as every rule of the grid has its ranges. */
const inOrder = (ranges: string) =>
  ranges
    .split(' ')
    .map((text) => ({ text, ...parseRange(text) }))
    .sort((a, b) => a.startRow - b.startRow || a.startColumn - b.startColumn)
    .map(({ text }) => text)
    .join(' ')
const plain = (xml: string) =>
  xml.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>')
/** The formats in the XML of a sheet, each as `ranges → formula`. */
const formats = (xml: string) =>
  [
    ...xml.matchAll(
      /<conditionalFormatting sqref="([^"]*)"><cfRule[^>]*><formula>(.*?)<\/formula>/g,
    ),
  ].map(([, ranges, formula]) => `${ranges} → ${plain(formula!)}`)

describe('a conditional format of several ranges', () => {
  it('is saved as Excel wrote it, and as it was saved', () => {
    const worksheet = {
      newConditionalFormattingRule: () => new FConditionalFormattingBuilder(),
    } as unknown as Parameters<typeof buildConditionalRule>[0]
    /** The section a save writes for a rule of a file, by way of the grid. */
    const saved = (ruleType: string, ranges: string, formula: string) => {
      const built = buildConditionalRule(worksheet, [], {
        ruleType,
        ranges: areas(ranges),
        formulas: [formula],
        text: /SEARCH\("(.*?)"/.exec(formula)?.[1],
        priority: 1,
        percent: false,
        bottom: false,
        cfvos: [],
        colors: [],
        iconReverse: false,
        showValue: true,
      })!
      const { ranges: shown, rule } = formatInGrid(built)
      return applyCfRules(
        '<worksheet><sheetData/></worksheet>',
        [{ ranges: shown, stopIfTrue: false, rule: { ...rule } }],
        { internDxf: () => 0 },
      )
    }
    for (const [type, ranges, formula] of EXCEL_FORMAT_RULES) {
      const once = saved(type, ranges, formula)
      const expected = `${inOrder(ranges)} → ${formula}`
      expect(formats(once)).toEqual([expected])
      const savedType = /<cfRule type="(\w+)"/.exec(once)![1]!
      expect(formats(saved(savedType, ranges, formula))).toEqual([expected])
    }
  })

  describe('in an opened workbook', () => {
    afterEach(closeWorkbooks)
    type Live = Awaited<ReturnType<typeof liveWorkbook>>
    const SHEET = 'xl/worksheets/sheet1.xml'
    const RANGES = 'B3:C6 F1:G2'

    /** BAC stands in B5 and G2 of the ranges, and beside them. */
    async function open(rule: string) {
      const parts = unzipSync(new Uint8Array(await blankXlsxBuffer()))
      const change = (path: string, from: string, to: string) => {
        parts[path] = strToU8(strFromU8(parts[path]!).replace(from, to))
      }
      const row = (n: number, ...columns: string[]) =>
        `<row r="${n}">${columns.map((c) => `<c r="${c}${n}" t="inlineStr"><is><t>BAC</t></is></c>`).join('')}</row>`
      change(
        SHEET,
        '<sheetData></sheetData>',
        `<sheetData>${row(2, 'G', 'K')}${row(5, 'B', 'J')}</sheetData><conditionalFormatting sqref="${RANGES}">${rule}</conditionalFormatting>`,
      )
      change(
        'xl/styles.xml',
        '</styleSheet>',
        '<dxfs count="1"><dxf><font><b/></font></dxf></dxfs></styleSheet>',
      )
      return liveWorkbook(zipSync(parts))
    }
    const CONTAINS =
      '<cfRule type="containsText" dxfId="0" priority="1" operator="containsText" text="BAC"><formula>NOT(ISERROR(SEARCH("BAC",B1)))</formula></cfRule>'
    const FORMULA =
      '<cfRule type="expression" dxfId="0" priority="1"><formula>B1="BAC"</formula></cfRule>'

    async function painted(live: Live) {
      const { unitId, subUnitId } = live.at('Sheet1')
      await settleConditionalFormats(live.runtime, unitId, subUnitId)
      await live.settle(500)
      await settleConditionalFormats(live.runtime, unitId, subUnitId)
      const view = live.runtime.univer.__getInjector().get(ConditionalFormattingViewModel)
      const shown: string[] = []
      for (const { startRow, endRow, startColumn, endColumn } of areas(RANGES))
        for (let row = startRow; row <= endRow; row++)
          for (let column = startColumn; column <= endColumn; column++) {
            const found = view.getCellCfs(unitId, subUnitId, row, column) ?? []
            if (found.some(({ result }) => Object.keys(result ?? {}).length > 0))
              shown.push(String.fromCharCode(65 + column) + String(row + 1))
          }
      return shown
    }
    const rule = (live: Live) => live.sheet('Sheet1').newConditionalFormattingRule()
    const savedFormats = async (live: Live) =>
      formats(strFromU8(unzipSync(await live.save())[SHEET]!))

    for (const [name, xml, formula] of [
      ['a text rule', CONTAINS, 'NOT(ISERROR(SEARCH("BAC",B1)))'],
      ['a formula', FORMULA, 'B1="BAC"'],
    ] as const)
      it(`${name} paints the cells it is true for and is saved unchanged beside a new rule`, async () => {
        const live = await open(xml)
        expect(await painted(live)).toEqual(['B5', 'G2'])
        live
          .sheet('Sheet1')
          .addConditionalFormattingRule(
            rule(live).whenNumberGreaterThan(7).setBold(true).setRanges(areas('K20:K22')).build(),
          )
        expect(await savedFormats(live)).toEqual(['K20:K22 → 7', `${inOrder(RANGES)} → ${formula}`])
      }, 60_000)

    it('is saved for the cell Excel counts from when it is made here', async () => {
      const live = await open(FORMULA)
      const sheet = live.sheet('Sheet1')
      const late = rule(live).whenTextContains('late').setBold(true)
      sheet.addConditionalFormattingRule(late.setRanges(areas('E12:E14 B9:B10')).build())
      const large = rule(live).whenFormulaSatisfied('=E9>5').setBold(true)
      sheet.addConditionalFormattingRule(large.setRanges(areas('E9:E10 B12:B14')).build())
      // the dialog's command, with the ranges in the order they were selected
      const ends = { type: 'highlightCell', subType: 'text', operator: 'endsWith', value: 'e' }
      const made = { ranges: areas('E12:E14 B9:B10'), rule: { ...ends, style: {} } }
      expect(
        await live.run('sheet.command.add-conditional-rule', { ...live.at('Sheet1'), rule: made }),
      ).toBe(true)
      expect(await savedFormats(live)).toEqual([
        'B9:B10 E12:E14 → RIGHT(B9,LEN("e"))="e"',
        'E9:E10 B12:B14 → B9>5',
        'B9:B10 E12:E14 → NOT(ISERROR(SEARCH("late",B9)))',
        `${inOrder(RANGES)} → B1="BAC"`,
      ])
    }, 60_000)
  })
})
