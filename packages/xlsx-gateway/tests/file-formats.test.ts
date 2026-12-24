// SPDX-License-Identifier: Apache-2.0
// The conditional formats of the file and those of the grid in one save
// (docs/spec/editors/spreadsheet.md, Rules of the file).
import { describe, expect, it } from 'vitest'
import { applyCfRules, type CfWireRule } from '../src/gateway/xlsx-cf'
import type { SheetCfState } from '../src/gateway/xlsx-gateway'
import { keepFileFormats } from '../src/glad/file-formats'

const block = (ranges: string, ...rules: string[]) =>
  `<conditionalFormatting sqref="${ranges}">${rules.join('')}</conditionalFormatting>`
const below = (value: number, priority: number) =>
  `<cfRule type="cellIs" dxfId="7" priority="${priority}" operator="lessThan"><formula>${value}</formula></cfRule>`
const date = (priority: number) =>
  `<cfRule type="timePeriod" dxfId="3" priority="${priority}" timePeriod="today"><formula>FLOOR(A1,1)=TODAY()</formula></cfRule>`
const BAR =
  '<cfRule type="dataBar" priority="2"><dataBar><cfvo type="min"/><cfvo type="max"/>' +
  '<color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"' +
  ' xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
  '<x14:id>{BAR}</x14:id></ext></extLst></cfRule>'
const extension = (rules: string) =>
  '<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"' +
  ' xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
  `<x14:conditionalFormattings>${rules}</x14:conditionalFormattings></ext></extLst>`
const TWIN =
  '<x14:conditionalFormatting><x14:cfRule type="dataBar" id="{BAR}"><x14:dataBar/></x14:cfRule>' +
  '<xm:sqref>C1:C5</xm:sqref></x14:conditionalFormatting>'
const STARS =
  '<x14:conditionalFormatting><x14:cfRule type="iconSet" priority="4" id="{STARS}">' +
  '<x14:iconSet iconSet="3Stars"/></x14:cfRule><xm:sqref>B1:B5</xm:sqref></x14:conditionalFormatting>'
const sheet = (formats: string, tail = '') =>
  `<worksheet><sheetData/>${formats}<pageMargins left="0.7"/>${tail}</worksheet>`

const area = { startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }
const made: CfWireRule = {
  ranges: [area],
  stopIfTrue: false,
  rule: { type: 'highlightCell', subType: 'number', operator: 'greaterThan', value: 5, style: {} },
}
const same = (file: number): CfWireRule => ({ ...made, file, same: true })
const bar = { type: 'dataBar', priority: 2 }

function save(xml: string, rules: CfWireRule[], shown?: SheetCfState['shown']) {
  const sheets = new Map([['S', xml]])
  const state = keepFileFormats({ sheetName: 'S', rules, ...(shown ? { shown } : {}) }, sheets)
  return applyCfRules(sheets.get('S')!, state.rules, { internDxf: () => 9 })
}
/** Priority, type and style of the rules, as they stand in the file. */
const rulesOf = (xml: string) =>
  [...xml.matchAll(/<(?:x14:)?cfRule type="(\w+)"(?: dxfId="(\d+)")?(?: priority="(\d+)")?/g)].map(
    ([, type, dxfId, priority]) => [priority, type, dxfId].filter(Boolean).join(' '),
  )

describe('the rules of the file in a save', () => {
  const TWO = block('A1:A5', below(0, 1), date(2)) + block('B1 B3', below(1, 3))
  const cell = (n: number, priority: number) => ({ n, type: 'cellIs', priority })

  it('stay to the byte when none has changed', () => {
    const xml = sheet(TWO + block('C1:C5', BAR), extension(TWIN + STARS))
    const shown = [cell(0, 1), { n: 3, ...bar }]
    expect(save(xml, [same(0), same(3)], shown)).toBe(xml)
  })

  it('stay when one is made, which comes first, and those the grid does not show too', () => {
    const shown = [cell(0, 1), cell(2, 3)]
    const xml = save(sheet(TWO, extension(STARS)), [made, same(0), same(2)], shown)
    expect(rulesOf(xml)).toEqual([
      '2 cellIs 7',
      '3 timePeriod 3',
      '4 cellIs 7',
      '1 cellIs 9',
      '5 iconSet',
    ])
    expect(xml).toContain(block('B1 B3', below(1, 4)))
  })

  it('go one by one', () => {
    const shown = [cell(0, 1), cell(2, 3)]
    expect(save(sheet(TWO), [same(2)], shown)).toBe(
      sheet(block('A1:A5', date(2)) + block('B1 B3', below(1, 3))),
    )
    expect(save(sheet(TWO), [same(0)], shown)).toBe(sheet(block('A1:A5', below(0, 1), date(2))))
  })

  it('take the order the person gave them, and the others keep their place among them', () => {
    const xml = save(sheet(TWO), [same(2), same(0)], [cell(0, 1), cell(2, 3)])
    expect(rulesOf(xml)).toEqual(['3 cellIs 7', '1 timePeriod 3', '2 cellIs 7'])
  })

  it('a changed one keeps its place and the style of the file', () => {
    const changed = { ...made, file: 0, dxfId: 7 }
    const xml = save(sheet(TWO), [changed, same(2)], [cell(0, 1), cell(2, 3)])
    expect(rulesOf(xml)).toEqual(['2 timePeriod 3', '3 cellIs 7', '1 cellIs 7'])
  })

  it('stay, all of them, when the reader counted them otherwise', () => {
    for (const shown of [[cell(1, 1)], [cell(0, 2)], [cell(9, 1)]]) {
      const xml = save(sheet(TWO), [made, same(0)], shown)
      expect(rulesOf(xml)).toEqual(['2 cellIs 7', '3 timePeriod 3', '4 cellIs 7', '1 cellIs 9'])
    }
  })

  it('are counted without a section whose cells cannot be read, which stays', () => {
    const odd = block('?', below(8, 5))
    expect(save(sheet(odd + TWO), [same(2)], [cell(0, 1), cell(2, 3)])).toBe(
      sheet(odd + block('A1:A5', date(2)) + block('B1 B3', below(1, 3))),
    )
  })

  it('all go for a caller that names none', () => {
    const xml = save(sheet(TWO + block('C1:C5', BAR), extension(TWIN + STARS)), [made])
    expect(rulesOf(xml)).toEqual(['1 cellIs 9', '2 iconSet'])
    expect(xml).not.toContain('{BAR}')
  })

  it('a deleted data bar takes its part in the extension list along (issue #2510)', () => {
    const xml = sheet(block('C1:C5', BAR), extension(TWIN))
    expect(save(xml, [], [{ n: 0, ...bar }])).toBe(sheet(''))
  })

  it('one whose settings are in the extension list cannot be changed', () => {
    const xml = sheet(block('C1:C5', BAR), extension(TWIN))
    expect(() => save(xml, [{ ...made, file: 0 }], [{ n: 0, ...bar }])).toThrow(
      /data-bar extension format/,
    )
  })
})
