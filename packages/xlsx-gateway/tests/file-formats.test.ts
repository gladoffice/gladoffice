// SPDX-License-Identifier: Apache-2.0
// The conditional formats of the file and those of the grid in one save
// (docs/spec/editors/spreadsheet.md, Rules of the file).
import { describe, expect, it } from 'vitest'
import { parseRange } from '../src/domain/cell-address'
import type { CfWireRule } from '../src/gateway/xlsx-cf'
import type { CfKeptRule } from '../src/glad/cf-rules'
import { applyDvRules } from '../src/gateway/xlsx-dv'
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
const same = (file: number): CfKeptRule => ({ file, same: true })
const resized = (file: number, ...ranges: string[]): CfKeptRule => ({
  file,
  same: true,
  ranges: ranges.map(parseRange),
})
const bar = { type: 'dataBar', priority: 2 }

function save(
  xml: string,
  rules: SheetCfState['rules'],
  shown?: SheetCfState['shown'],
  append = false,
) {
  const sheets = new Map([['S', xml]])
  const state = { sheetName: 'S', rules, append, ...(shown ? { shown } : {}) }
  const write = keepFileFormats(state, sheets)
  return write(sheets.get('S')!, { internDxf: () => 9 })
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

  it('a deleted data bar leaves the other rules of its range, however its id is written', () => {
    const other =
      '<x14:conditionalFormatting><x14:cfRule type="expression" priority="5" id="{OTHER}">' +
      '<xm:f>Data!A1&gt;0</xm:f></x14:cfRule><xm:sqref>C1:C5</xm:sqref></x14:conditionalFormatting>'
    for (const [id, twin] of [
      ['<x14:id xmlns:x14="http://a">{BAR}</x14:id>', ''],
      ['<y:id xmlns:y="http://a"> {BAR} </y:id>', ''],
      // no link at all: nobody knows its part
      ['<x14:id/>', TWIN],
    ] as const) {
      const rule = BAR.replace('<x14:id>{BAR}</x14:id>', id)
      const xml = sheet(block('C1:C5', rule), extension(TWIN + other))
      expect(save(xml, [], [{ n: 0, ...bar }])).toContain(extension(twin + other))
    }
  })

  it('a linked data bar with an attribute on its id takes other settings in both halves', () => {
    const rule = BAR.replace('<x14:id>', '<x14:id xmlns:x14="http://a">')
    const twin = TWIN.replace(
      '<x14:dataBar/>',
      '<x14:dataBar><x14:negativeFillColor rgb="FFFF0000"/></x14:dataBar>',
    )
    const limits = { min: { type: 'min' }, max: { type: 'max' } }
    const config = { ...limits, positiveColor: '#00FF00', nativeColor: '#0000FF' }
    const change: CfKeptRule = {
      ...resized(0, 'C1:C5'),
      bar: { rule: { type: 'dataBar', config }, changed: ['nativeColor'] },
    }
    const xml = save(sheet(block('C1:C5', rule), extension(twin)), [change], [{ n: 0, ...bar }])
    expect(xml).toContain('<x14:negativeFillColor rgb="FF0000FF"/>')
  })

  it('one with other cells keeps all else but the numbers, also its part in the extension list', () => {
    const numbered = (rule: string, priority: number) =>
      rule.replace(/ priority="\d"/, ` priority="${priority}"`)
    const xml = sheet(block('C1:C5', BAR, date(3)), extension(TWIN + STARS))
    expect(save(xml, [resized(0, 'C1:C2', 'D4')], [{ n: 0, ...bar }])).toBe(
      sheet(
        block('C1:C2 D4', numbered(BAR, 1)) + block('C1:C5', date(2)),
        extension(TWIN.replace('C1:C5', 'C1:C2 D4') + numbered(STARS, 3)),
      ),
    )
  })

  it('a data bar of LibreOffice, whose empty elements have end tags, takes other settings', () => {
    const spelled = (text: string) =>
      text.replace(/<((?:x14:)?(?:cfvo|\w*[cC]olor))( [^>]*)\/>/g, '<$1$2></$1>')
    const twin = TWIN.replace(
      '<x14:dataBar/>',
      '<x14:dataBar maxLength="100" minLength="0"><x14:cfvo type="autoMin" value="0"/><x14:cfvo type="autoMax" value="0"/>' +
        '<x14:negativeFillColor rgb="FFFF0000"/><x14:axisColor rgb="FF000000"/></x14:dataBar>',
    )
    const limits = { min: { type: 'num', value: 3 }, max: { type: 'max' } }
    const config = { ...limits, positiveColor: '#00FF00', nativeColor: '#0000FF', isGradient: true }
    const change: CfKeptRule = {
      ...resized(1, 'C1:C5'),
      bar: { rule: { type: 'dataBar', config }, changed: ['min', 'positiveColor', 'nativeColor'] },
    }
    const first = '<cfRule type="duplicateValues" dxfId="7" priority="1"/>'
    const file = spelled(sheet(block('A1:A5', first) + block('C1:C5', BAR), extension(twin)))
    const shown = [
      { n: 0, type: 'duplicateValues', priority: 1 },
      { n: 1, ...bar },
    ]
    expect(save(file, [same(0), change], shown)).toBe(
      file
        .replace('<cfvo type="min"></cfvo>', '<cfvo type="num" val="3"/>')
        .replace('<color rgb="FF638EC6"></color>', '<color rgb="FF00FF00"/>')
        .replace(' minLength="0"', '$& negativeBarColorSameAsPositive="0"')
        .replace(
          /<x14:cfvo type="autoMin".*?<\/x14:cfvo>/,
          '<x14:cfvo type="num"><xm:f>3</xm:f></x14:cfvo>',
        )
        .replace(
          /<x14:negativeFillColor.*?<\/x14:negativeFillColor>/,
          '<x14:negativeFillColor rgb="FF0000FF"/>',
        ),
    )
  })

  it('a formula is written for the first of the new cells', () => {
    const over = (cell: string) =>
      `<cfRule type="expression" dxfId="7" priority="1"><formula>${cell}&gt;$F$1</formula></cfRule>`
    const shown = [{ n: 0, type: 'expression', priority: 1 }]
    expect(save(sheet(block('A1:A5', over('B1'))), [resized(0, 'C4:C5', 'B9')], shown)).toBe(
      sheet(block('C4:C5 B9', over('C4'))),
    )
  })

  it('those with one number go by the order the person gave them', () => {
    const tied = sheet(block('A1:A5', below(0, 1)) + block('B1', below(1, 1)))
    const shown = [cell(0, 1), cell(1, 1)]
    expect(save(tied, [same(0), same(1)], shown)).toBe(tied)
    expect(rulesOf(save(tied, [same(1), same(0)], shown))).toEqual(['2 cellIs 7', '1 cellIs 7'])
    // one that is found by its number again gets one of its own
    expect(save(tied, [same(0), resized(1, 'B2')], shown)).toBe(
      sheet(block('A1:A5', below(0, 1)) + block('B2', below(1, 2))),
    )
  })

  it('whole columns are none the reader counts', () => {
    const whole = block('A:A', below(8, 5))
    expect(save(sheet(whole + TWO), [same(2)], [cell(0, 1), cell(2, 3)])).toBe(
      sheet(whole + block('A1:A5', date(2)) + block('B1 B3', below(1, 3))),
    )
  })

  it('stay behind those a caller adds', () => {
    const xml = save(sheet(TWO), [made, made], undefined, true)
    expect(rulesOf(xml)).toEqual([
      '3 cellIs 7',
      '4 timePeriod 3',
      '5 cellIs 7',
      '1 cellIs 9',
      '2 cellIs 9',
    ])
    expect(save(sheet(TWO), [], undefined, true)).toBe(sheet(TWO))
  })
})

describe('a validation of the file that loses cells to a new one', () => {
  it('writes the formulas for the first cell a rule keeps', () => {
    const base =
      '<dataValidation type="custom" sqref="A1:A5 C3:C8 A9">' +
      '<formula1>AND(A1&gt;B1,A1&lt;$D$1)</formula1></dataValidation>'
    const extended =
      '<x14:dataValidation type="custom"><x14:formula1><xm:f>A1&gt;Other!B1</xm:f></x14:formula1>' +
      '<xm:sqref>A1:A5 C3:C8</xm:sqref></x14:dataValidation>'
    const xml = applyDvRules(
      `<worksheet><sheetData/><dataValidations count="1">${base}</dataValidations><extLst>` +
        '<ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}" ' +
        'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">' +
        '<x14:dataValidations xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main" ' +
        `count="1">${extended}</x14:dataValidations></ext></extLst></worksheet>`,
      [
        {
          ranges: [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }],
          rule: { type: 'decimal', operator: 'greaterThan', formula1: '3' },
        },
      ],
      { append: true },
    )
    expect(xml).toContain('sqref="C3:C8 A9"><formula1>AND(C3&gt;D3,C3&lt;$D$1)</formula1>')
    expect(xml).toContain('<xm:f>C3&gt;Other!D3</xm:f>')
    expect(xml).toContain('<xm:sqref>C3:C8</xm:sqref>')
  })
})
