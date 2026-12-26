// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, What moves with rows and columns: every element of a sheet
// that holds a cell position, after each kind of move.
import { describe, expect, it } from 'vitest'
import type { Move } from '../src/glad/move-references'
import { moveSheetParts } from '../src/glad/move-sheet'
import { shiftDefinedNames } from '../src/gateway/xlsx-structure'

const sheet = (around: string, before = '') =>
  `<worksheet xmlns:x14="x">${before}<sheetData><row r="1"><c r="A1"><f>A9</f></c></row></sheetData>${around}</worksheet>`
/** What `around` is after `move` on Data, on that sheet or on another one. */
function after(around: string, move: Move, name = 'Data', before = ''): string {
  const moved = moveSheetParts(sheet(around, before), name, move)
  const cells = '<sheetData><row r="1"><c r="A1"><f>A9</f></c></row></sheetData>'
  expect(moved).toContain(cells)
  return moved
    .replace(cells, '|')
    .slice('<worksheet xmlns:x14="x">'.length + 1, -'</worksheet>'.length)
}
const change = (
  kind: 'insert' | 'delete',
  axis: 'row' | 'column',
  at: number,
  count = 1,
): Move => ({
  kind,
  axis,
  sheet: 'Data',
  at,
  count,
})
const drag = (from: number, count: number, before: number): Move => ({
  kind: 'reorder',
  axis: 'row',
  sheet: 'Data',
  from,
  count,
  before,
})
const block: Extract<Move, { kind: 'block' }> = {
  kind: 'block',
  sheet: 'Data',
  from: { startRow: 1, endRow: 3, startColumn: 0, endColumn: 1 },
  toSheet: 'Data',
  toRow: 1,
  toColumn: 4,
}

describe('every element that names cells', () => {
  const each: [string, string, string][] = [
    ['a merge', '<mergeCells count="1"><mergeCell ref="A5:B6"/></mergeCells>', 'A6:B7'],
    ['a merged row', '<mergeCells count="1"><mergeCell ref="5:5"/></mergeCells>', '6:6'],
    [
      'an allow-edit range',
      '<protectedRanges><protectedRange name="a" sqref="A5 C5:D6"/></protectedRanges>',
      'A6 C6:D7',
    ],
    ['an ignored error', '<ignoredErrors><ignoredError sqref="A5"/></ignoredErrors>', 'A6'],
    ['a watched cell', '<cellWatches><cellWatch r="A5"/></cellWatches>', 'A6'],
    [
      'a scenario',
      '<scenarios><scenario name="s" count="1"><inputCells r="A5" val="1"/></scenario></scenarios>',
      'A6',
    ],
    [
      'a saved view',
      '<customSheetViews><customSheetView guid="g"><rowBreaks count="1" manualBreakCount="1"><brk id="5" max="16383" man="1"/></rowBreaks></customSheetView></customSheetViews>',
      '6',
    ],
    [
      'a page break',
      '<rowBreaks count="1" manualBreakCount="1"><brk id="4" man="1"/></rowBreaks>',
      '5',
    ],
    ['a sort', '<sortState ref="A2:B9"><sortCondition ref="A5:A9"/></sortState>', 'A6:A10'],
    [
      'a link',
      '<hyperlinks><hyperlink ref="A5" location="Data!C7"/></hyperlinks>',
      'A6" location="Data!C8',
    ],
    [
      'an Excel 2010 rule',
      '<extLst><ext uri="u"><x14:conditionalFormattings><x14:conditionalFormatting><x14:cfRule type="expression" id="{1}"><xm:f>A5&gt;Other!$B$2</xm:f></x14:cfRule><xm:sqref>A5:A8</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>',
      '<xm:sqref>A6:A9</xm:sqref>',
    ],
    [
      'a sparkline',
      '<extLst><ext uri="u"><x14:sparklineGroups><x14:sparklineGroup><x14:sparklines><x14:sparkline><xm:f>Data!B5:D5</xm:f><xm:sqref>A5</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst>',
      '<xm:f>Data!B6:D6</xm:f><xm:sqref>A6</xm:sqref>',
    ],
    [
      'a control',
      '<controls><control shapeId="1"><controlPr linkedCell="$A$5" listFillRange="Data!A5:A6"/></control></controls>',
      'linkedCell="$A$6" listFillRange="Data!A6:A7"',
    ],
  ]

  it.each(each)('%s goes with its rows', (_what, element, moved) => {
    const result = after(element, change('insert', 'row', 1))
    expect(result).toContain(moved)
    // back where it was, to the letter
    expect(after(result, change('delete', 'row', 1))).toBe(element)
  })

  it.each(each.filter(([what]) => !['a control', 'a sort', 'a saved view'].includes(what)))(
    '%s goes when its rows are deleted, with the list it was alone in',
    (_what, element) => {
      expect(after(element, change('delete', 'row', 1, 9))).toBe('')
    },
  )

  it('nothing changes when the move is behind it, or on another sheet', () => {
    const all = each.map(([, element]) => element).join('')
    expect(after(all, change('insert', 'row', 40))).toBe(all)
    expect(after(all, change('insert', 'column', 9))).toBe(all)
    const elsewhere = after(all, change('insert', 'row', 1), 'Other')
    expect(elsewhere).toBe(
      all
        .replace('Data!C7', 'Data!C8')
        .replace('B5:D5', 'B6:D6')
        .replace('Data!A5:A6', 'Data!A6:A7'),
    )
  })
})

const cf = (ranges: string, ...formulas: string[]) =>
  `<conditionalFormatting sqref="${ranges}">${formulas
    .map(
      (f, at) =>
        `<cfRule type="expression" dxfId="0" priority="${at + 1}"><formula>${f}</formula></cfRule>`,
    )
    .join('')}</conditionalFormatting>`

describe('rules', () => {
  it('a rule whose cells come to read differently is written once more, the others are not', () => {
    // each reads the cell above; row 4 goes, so C5 lost the cell it read
    const result = after(cf('C3:C6', 'C2&gt;1', '$A$1=1'), change('delete', 'row', 3))
    const fixed = cf('C3:C5', '$A$1=1').replace('priority="1"', 'priority="2"')
    expect(result).toBe(cf('C3 C5', 'C2&gt;1') + cf('C4', '#REF!&gt;1') + fixed)
  })

  it('a deleted row that a rule read leaves #REF! in the cells that read it only', () => {
    const list = `<dataValidations count="1"><dataValidation type="custom" xr:uid="{A}" sqref="B4:B6"><formula1>A3=1</formula1></dataValidation></dataValidations>`
    // B4 reads A3 of the deleted row, B5 and B6 read on
    expect(after(list, change('delete', 'row', 2))).toBe(
      `<dataValidations count="2"><dataValidation type="custom" xr:uid="{A}" sqref="B3"><formula1>#REF!=1</formula1></dataValidation>` +
        `<dataValidation type="custom" sqref="B4:B5"><formula1>A3=1</formula1></dataValidation></dataValidations>`,
    )
  })

  it('an Excel 2010 rule written twice gets an id of its own', () => {
    const rule = (id: string, formula: string, ranges: string) =>
      `<x14:conditionalFormatting><x14:cfRule type="expression" id="${id}"><xm:f>${formula}</xm:f></x14:cfRule><xm:sqref>${ranges}</xm:sqref></x14:conditionalFormatting>`
    const id = '{00000000-0000-0000-0000-0000000000A1}'
    const result = after(rule(id, 'Other!A3=1', 'B4:B6'), {
      ...change('delete', 'row', 2),
      sheet: 'Other',
    })
    expect(result).toBe(
      rule(id, 'Other!#REF!=1', 'B4') +
        rule('{00000000-0000-0000-0000-0000000100A2}', 'Other!A3=1', 'B5:B6'),
    )
  })

  it('a rule and its part in the extension list keep one id for the two, each time it is split', () => {
    const id = '{00000000-0000-0000-0000-0000000000A1}'
    const bar =
      '<conditionalFormatting sqref="B2:B9"><cfRule type="dataBar" priority="1"><dataBar><cfvo type="min"/><cfvo type="formula" val="D3"/><color rgb="FF638EC6"/></dataBar>' +
      `<extLst><ext uri="u"><x14:id>${id}</x14:id></ext></extLst></cfRule></conditionalFormatting><extLst><ext uri="v"><x14:conditionalFormattings><x14:conditionalFormatting>` +
      `<x14:cfRule type="dataBar" id="${id}"><x14:dataBar><x14:cfvo type="min"/><x14:cfvo type="formula"><xm:f>D3</xm:f></x14:cfvo></x14:dataBar></x14:cfRule><xm:sqref>B2:B9</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>`
    const moved = [3, 6, 3].reduce((xml, at) => after(xml, change('insert', 'row', at)), bar)
    const halves = (of: RegExp) => [...moved.matchAll(of)].map((match) => match.slice(1))
    const own = halves(/sqref="([^"]*)".*?val="([^"]*)".*?<x14:id>([^<]*)/g)
    expect(own.length).toBeGreaterThan(2)
    expect(new Set(own.map(([, , of]) => of)).size).toBe(own.length)
    expect(
      halves(/<x14:cfRule type="dataBar" id="([^"]*)".*?<xm:f>([^<]*).*?<xm:sqref>([^<]*)/g),
    ).toEqual(own.map(([cells, limit, of]) => [of, limit, cells]))
  })

  it('a rule of another sheet that reads the moved cells follows them', () => {
    expect(after(cf('A1:A3', 'Data!$B$5&gt;A1'), change('insert', 'row', 1), 'Other')).toBe(
      cf('A1:A3', 'Data!$B$6&gt;A1'),
    )
  })

  it('a threshold moves, a number stays', () => {
    const scale = (cell: string) =>
      `<conditionalFormatting sqref="A1:A2"><cfRule type="colorScale" priority="1"><colorScale><cfvo type="num" val="5"/><cfvo type="formula" val="${cell}"/></colorScale></cfRule></conditionalFormatting>`
    expect(after(scale('$C$5'), change('insert', 'row', 3))).toBe(scale('$C$6'))
  })
})

describe('dragged rows and blocks', () => {
  it('an allow-edit range keeps its cells, a torn merge goes', () => {
    const ranges = (sqref: string) =>
      `<protectedRanges><protectedRange name="a" sqref="${sqref}"/></protectedRanges>`
    expect(after(ranges('A2:B4'), drag(2, 1, 8))).toBe(ranges('A2:B3 A8:B8'))
    expect(
      after('<mergeCells count="1"><mergeCell ref="A2:A3"/></mergeCells>', drag(2, 1, 8)),
    ).toBe('')
  })

  it('page breaks go with their rows and stay in order', () => {
    const breaks = (...ids: number[]) =>
      `<rowBreaks count="${ids.length}" manualBreakCount="${ids.length}">${ids.map((id) => `<brk id="${id}" man="1"/>`).join('')}</rowBreaks>`
    expect(after(breaks(2, 5), drag(2, 1, 9))).toBe(breaks(4, 8))
  })

  it('a page break stays when the first line of the other axis is deleted', () => {
    const rows = '<rowBreaks count="1"><brk id="4"/></rowBreaks>'
    const columns = '<colBreaks count="1"><brk id="4"/></colBreaks>'
    expect(after(rows + columns, change('delete', 'column', 0))).toBe(
      rows + columns.replace('4', '3'),
    )
    expect(after(rows + columns, change('delete', 'row', 0))).toBe(rows.replace('4', '3') + columns)
  })

  it('a block takes its links, ranges, rules, filter and sparkline along; merges and breaks stay', () => {
    const element = (ref: string, link = ref) =>
      `<hyperlinks><hyperlink ref="${link}" display="d"/></hyperlinks>` +
      `<ignoredErrors><ignoredError sqref="${ref}"/></ignoredErrors>` +
      cf(ref, `${ref}=1`)
    const stay =
      '<mergeCells count="1"><mergeCell ref="A2:B2"/></mergeCells>' +
      '<rowBreaks count="1"><brk id="2"/></rowBreaks>'
    expect(after(stay + element('A2'), block)).toBe(stay + element('E2'))
    const filter = (ref: string) => `<autoFilter ref="${ref}"/>`
    expect(after(filter('A2:B4'), block)).toBe(filter('E2:F4'))
    expect(after(filter('A1:B4'), block)).toBe(filter('A1:B4'))
    // the sheet keeps its own when the cells leave it
    expect(after(filter('A2:B4'), { ...block, toSheet: 'Other' })).toBe(filter('A2:B4'))
    // what stood where the block lands is overwritten
    expect(after(element('F3'), block)).toBe('')
  })
})

describe('a filter', () => {
  const filter = (ref: string, ...ids: number[]) =>
    `<autoFilter ref="${ref}">${ids.map((id) => `<filterColumn colId="${id}"><top10 val="3"/></filterColumn>`).join('')}</autoFilter>`

  it('keeps its criteria on their columns', () => {
    expect(after(filter('B1:E9', 0, 2), change('insert', 'column', 2))).toBe(filter('B1:F9', 0, 3))
    expect(after(filter('B1:E9', 0, 2), change('delete', 'column', 1))).toBe(filter('B1:D9', 1))
    expect(after(filter('B1:E9', 0, 2), change('insert', 'column', 0))).toBe(filter('C1:F9', 0, 2))
  })

  it('goes with its header row', () => {
    expect(after(filter('B2:E9', 0), change('delete', 'row', 1))).toBe('')
    expect(after(filter('B2:E9', 0), change('delete', 'row', 2))).toBe(filter('B2:E8', 0))
  })

  it('has its hidden name go along with a block that holds it; the print area stays', () => {
    const names = (filter: string) =>
      `<workbook><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Data!${filter}</definedName><definedName name="_xlnm.Print_Area" localSheetId="0">Data!$A$2:$B$4</definedName></definedNames></workbook>`
    const op = {
      kind: 'move-range',
      from: block.from,
      to: { startRow: 1, endRow: 3, startColumn: 4, endColumn: 5 },
    } as const
    const moved = (filter: string) => shiftDefinedNames(names(filter), 'Data', [op])
    expect(moved('$A$2:$B$4')).toBe(names('$E$2:$F$4'))
    expect(moved('$A$1:$B$4')).toBe(names('$A$1:$B$4'))
    expect(moved('$E$2:$F$4')).toBe(names('$E$2:$F$4'))
  })
})

describe('a rule some of whose cells come to read differently', () => {
  // each of A5:A8 is compared with the cell above it: next to the line it reads another one
  const ABOVE = 'A4&lt;&gt;A5'
  const removed = change('delete', 'row', 5)
  const found = (xml: string, pattern: RegExp) => [...xml.matchAll(pattern)].map(([full]) => full)

  it('is split alone, and the others of its block stay whole', () => {
    const xml = after(
      '<conditionalFormatting sqref="A5:A8">' +
        `<cfRule type="expression" dxfId="3" priority="1"><formula>${ABOVE}</formula></cfRule>` +
        '<cfRule type="cellIs" dxfId="4" priority="2" operator="greaterThan"><formula>7</formula></cfRule>' +
        '</conditionalFormatting>',
      removed,
    )
    expect(found(xml, /<conditionalFormatting[\s\S]*?<\/conditionalFormatting>/g)).toEqual([
      '<conditionalFormatting sqref="A5 A7"><cfRule type="expression" dxfId="3" priority="1">' +
        `<formula>${ABOVE}</formula></cfRule></conditionalFormatting>`,
      '<conditionalFormatting sqref="A6"><cfRule type="expression" dxfId="3" priority="1">' +
        '<formula>#REF!&lt;&gt;A6</formula></cfRule></conditionalFormatting>',
      '<conditionalFormatting sqref="A5:A7"><cfRule type="cellIs" dxfId="4" priority="2" ' +
        'operator="greaterThan"><formula>7</formula></cfRule></conditionalFormatting>',
    ])
  })

  it('is split in the extension list too, which counts its parts', () => {
    const xml = after(
      '<extLst><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}" xmlns:x14="x14">' +
        '<x14:dataValidations xmlns:xm="xm" count="2">' +
        '<x14:dataValidation type="custom" xr:uid="{1}"><x14:formula1>' +
        `<xm:f>${ABOVE}</xm:f></x14:formula1><xm:sqref>A5:A8</xm:sqref></x14:dataValidation>` +
        '<x14:dataValidation type="custom" xr:uid="{2}"><x14:formula1>' +
        '<xm:f>Other!B1&gt;$B$8</xm:f></x14:formula1><xm:sqref>B1:B2</xm:sqref>' +
        '</x14:dataValidation></x14:dataValidations></ext></extLst>',
      removed,
    )
    expect(xml).toContain('count="3"')
    expect(found(xml, /xr:uid="[^"]*"/g)).toEqual(['xr:uid="{1}"', 'xr:uid="{2}"'])
    expect(found(xml, /<xm:(f|sqref)>.*?<\/xm:\1>/g)).toEqual([
      `<xm:f>${ABOVE}</xm:f>`,
      '<xm:sqref>A5 A7</xm:sqref>',
      '<xm:f>#REF!&lt;&gt;A6</xm:f>',
      '<xm:sqref>A6</xm:sqref>',
      '<xm:f>Other!B1&gt;$B$7</xm:f>',
      '<xm:sqref>B1:B2</xm:sqref>',
    ])
  })
})
