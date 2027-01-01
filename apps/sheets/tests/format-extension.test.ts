// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// Conditional formats a file has in its extension list alone, as Excel writes one that reads
// another sheet or an icon set newer than 2007's (docs/spec/editors/spreadsheet.md, Rules of the
// file).
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { applyAiConditionalFormat } from '../src/renderer/univer-sync/ai-apply'
import { changeLines, fileRules, formatBook, gridRules, painted } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

const SHEET = 'Sheet1'
const extension = (rules: string) =>
  '<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"' +
  ' xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
  `<x14:conditionalFormattings>${rules}</x14:conditionalFormattings></ext></extLst>`
const listed = (cells: string, attributes: string, body: string) =>
  '<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
  `<x14:cfRule ${attributes}>${body}</x14:cfRule><xm:sqref>${cells}</xm:sqref></x14:conditionalFormatting>`
const fill = (rgb: string) =>
  `<x14:dxf><fill><patternFill><bgColor rgb="${rgb}"/></patternFill></fill></x14:dxf>`
const stops = ['0', '2', '3']
  .map((at) => `<x14:cfvo type="num"><xm:f>${at}</xm:f></x14:cfvo>`)
  .join('')

const EQUAL = listed(
  'A2:A4',
  'type="cellIs" priority="2" operator="equal" id="{21E64445-0000-4000-8000-000000000001}"',
  `<xm:f>$F$1</xm:f>${fill('FF00B050')}`,
)
const BEGINS = listed(
  'B2:B4',
  'type="beginsWith" priority="3" operator="beginsWith" id="{21E64445-0000-4000-8000-000000000002}"',
  `<xm:f>LEFT(B2,LEN($F$2))=$F$2</xm:f><xm:f>$F$2</xm:f>${fill('FFFFFF00')}`,
)
const STARS = listed(
  'C2:C4',
  'type="iconSet" priority="4" id="{21E64445-0000-4000-8000-000000000003}"',
  `<x14:iconSet iconSet="3Stars">${stops}</x14:iconSet>`,
)
const MIXED = listed(
  'D2:D4',
  'type="iconSet" priority="5" id="{21E64445-0000-4000-8000-000000000004}"',
  `<x14:iconSet custom="1">${stops}<x14:cfIcon iconSet="3Signs" iconId="0"/>` +
    '<x14:cfIcon iconSet="NoIcons" iconId="0"/><x14:cfIcon iconSet="3Flags" iconId="2"/></x14:iconSet>',
)
const PLAIN =
  '<conditionalFormatting sqref="E2:E4"><cfRule type="expression" dxfId="0" priority="1">' +
  '<formula>E2&gt;1</formula></cfRule></conditionalFormatting>'

const open = async () =>
  liveWorkbook(
    await formatBook(
      {
        ...{ A2: 1, A3: 2, A4: 2, B2: 'Abc', B3: 'xyz', F1: 2, F2: 'ab' },
        ...{ C2: 1, C3: 2, C4: 3, D2: 1, D3: 2, D4: 3, E2: 2 },
      },
      PLAIN + extension(EQUAL + BEGINS + STARS + MIXED),
    ),
  )
type Live = Awaited<ReturnType<typeof open>>
const saved = async (live: Live) =>
  strFromU8(unzipSync(await live.save())['xl/worksheets/sheet1.xml']!)
const ruleOn = (live: Live, column: number) =>
  gridRules(live, SHEET).find(({ ranges }) => ranges[0]!.startColumn === column)!
const edit = (live: Live) =>
  applyAiConditionalFormat(live.sheet(SHEET), {
    range: 'H2:H4',
    rule: { kind: 'number', operator: 'greaterThan', value: 5, format: { bold: true } },
  } as Parameters<typeof applyAiConditionalFormat>[1])
const without = (xml: string) => xml.replaceAll(/ priority="\d+"/g, '')

describe('a conditional format of the extension list alone', () => {
  it('is shown with the style it has beside it, and a set of icons with its own', async () => {
    const live = await open()
    const cells = await painted(live, SHEET, 6, 6)
    const look = (cell: string) => JSON.parse(cells[cell] ?? '{}')
    expect(look('A2')).toEqual({})
    expect(look('A3').bg.rgb).toBe('rgb(0,176,80)')
    expect(look('B2').bg.rgb).toBe('rgb(255,255,0)')
    expect(look('B3')).toEqual({})
    const icon = (cell: string) => [look(cell).iconSet?.iconType, look(cell).iconSet?.iconId]
    expect(['C2', 'C3', 'C4'].map(icon)).toEqual([
      ['3Stars', '2'],
      ['3Stars', '1'],
      ['3Stars', '0'],
    ])
    expect(['D2', 'D3', 'D4'].map(icon)).toEqual([
      ['3Signs', '2'],
      ['EMPTY_ICON_TYPE', '2'],
      ['3Flags', '0'],
    ])
  }, 60_000)

  it('stays as the file has it beside a new one and inserted rows', async () => {
    const live = await open()
    edit(live)
    expect(await saved(live)).toSatisfy((xml: string) =>
      [EQUAL, BEGINS, STARS, MIXED].every((rule) => without(xml).includes(without(rule))),
    )
    await changeLines(live, SHEET, { kind: 'insert-rows', index: 2, count: 1 })
    const xml = await saved(live)
    for (const column of ['A', 'B', 'C', 'D'])
      expect(xml).toContain(`<xm:sqref>${column}2:${column}5</xm:sqref>`)
  }, 60_000)

  it('goes out of the list when it is deleted, and the last one takes the list along', async () => {
    const live = await open()
    live.sheet(SHEET).deleteConditionalFormattingRule(ruleOn(live, 0).cfId)
    const xml = await saved(live)
    expect(xml).not.toContain('000000000001}')
    expect(fileRules(xml)).toHaveLength(4)
    for (const column of [1, 2, 3])
      live.sheet(SHEET).deleteConditionalFormattingRule(ruleOn(live, column).cfId)
    const rest = await saved(live)
    expect(rest).not.toContain('<extLst')
    expect(fileRules(rest)).toHaveLength(1)
  }, 60_000)

  it('is an ordinary one in its place once it is edited', async () => {
    const live = await open()
    const { cfId, ranges, rule } = ruleOn(live, 0)
    const style = { ...(rule as { style?: object }).style, bl: 1 }
    live.sheet(SHEET).setConditionalFormattingRule(cfId, {
      ...{ cfId, ranges, stopIfTrue: false },
      rule: { ...rule, style } as typeof rule,
    })
    const xml = await saved(live)
    expect(xml).not.toContain('000000000001}')
    expect(xml).toMatch(
      /sqref="A2:A4"><cfRule type="expression"[^>]* priority="2"[^>]*><formula>A2=\(\$F\$1\)</,
    )
  }, 60_000)
})
