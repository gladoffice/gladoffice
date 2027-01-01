// SPDX-License-Identifier: Apache-2.0
// The accessibility check of workbooks (docs/spec/document-accessibility.md, Part E).
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { expect, it } from 'vitest'
import { checkCells, checkSheets, type CellLook, type SheetFacts } from '../src/accessibility'

const sheet = (name: string, more: Partial<SheetFacts> = {}): SheetFacts => ({
  id: name,
  name,
  visuals: [],
  tables: [],
  merges: [],
  ...more,
})
const found = (...sheets: SheetFacts[]) =>
  checkSheets(sheets).map(({ rule, sheet: name, visualId }) => [
    rule,
    name,
    ...(visualId ? [visualId] : []),
  ])

it('a new sheet’s own name says nothing in a workbook of several shown sheets', () => {
  expect(found(sheet('Sheet1'))).toEqual([])
  expect(found(sheet('Sheet1'), sheet('Notes', { hidden: true }))).toEqual([])
  expect(
    found(sheet('Sheet1'), sheet('Tabelle 2'), sheet('工作表3'), sheet('Sheet of 2026')),
  ).toEqual(['Sheet1', 'Tabelle 2', '工作表3'].map((name) => ['sheet_name', name]))
})

it('pictures and charts need alternative text unless they are decorative, a group as a whole', () => {
  const visual = (id: string, kind: string, range: string, more = {}) => ({
    id,
    kind,
    area: parseRange(range),
    ...more,
  })
  const visuals = [
    visual('photo', 'image', 'A1:B2'),
    visual('told', 'image', 'A1:B2', { altText: 'A lake' }),
    visual('line', 'image', 'A1:B2', { altText: '' }),
    visual('sales', 'chart', 'A1:B2'),
    visual('box', 'shape', 'A1:B2'),
    visual('group', 'group', 'D1:H9'),
    visual('part', 'image', 'D1:E2', { inGroup: true }),
    visual('other', 'chart', 'D1:H9', { inGroup: true }),
    visual('shapes', 'group', 'E2:K2'),
  ]
  expect(found(sheet('Costs', { visuals }))).toEqual(
    ['photo', 'sales', 'group'].map((id) => ['missing_alt_text', 'Costs', id]),
  )
  const named = visual('camera', 'image', 'A1:B2', { altText: 'IMG_2041.jpg' })
  expect(found(sheet('Costs', { visuals: [named] }))).toEqual([
    ['missing_alt_text', 'Costs', 'camera'],
  ])
  // a larger group from the same corner
  const around = visual('around', 'group', 'D1:Z99')
  expect(found(sheet('Costs', { visuals: [around, ...visuals.slice(5)] }))).toEqual([
    ['missing_alt_text', 'Costs', 'group'],
  ])
  // the reader has no visual for its group
  expect(found(sheet('Costs', { visuals: [visuals[6]!] }))).toEqual([['missing_alt_text', 'Costs']])
  visuals[5] = visual('group', 'group', 'D1:H9', { altText: 'The plan' })
  expect(found(sheet('Costs', { visuals: visuals.slice(5) }))).toEqual([])
})

it('a table needs a header row, and none of its cells merged', () => {
  const tables = [
    { name: 'Bare', area: parseRange('A1:C9'), headers: 0 },
    { name: 'Good', area: parseRange('E3:G9'), headers: 1 },
  ]
  const merges = ['A1:B1', 'E3:F3', 'E1:G1', 'J2:K2', 'J5:K5'].map(parseRange)
  const filter = parseRange('J2:L9')
  const issues = checkSheets([sheet('Costs', { tables, merges, filter })])
  expect(issues.map(({ rule, area }) => [rule, area])).toEqual([
    ['table_header', tables[0]!.area],
    ['merged_header', merges[1]],
    ['merged_header', merges[3]],
  ])
})

const cellsOf = (
  cells: [range: string, value: unknown, look: CellLook][],
  painted: string[] = [],
) =>
  checkCells({
    id: 'Costs',
    name: 'Costs',
    each: (visit) => {
      for (const [range, value, look] of cells) {
        const { startRow, startColumn } = parseRange(range)
        visit(startRow, startColumn, look, value)
      }
    },
    look: (style) => style as CellLook,
    painted: painted.map(parseRange),
  }).map(({ rule, area, message }) => [rule, area?.startRow, area?.startColumn, message])

it('text of too little contrast is told once for each pair of colours, where its colours are certain', () => {
  const pale = { color: '#BBBBBB' }
  expect(
    cellsOf([
      ['A1', 'x', { color: '#595959' }],
      ['B2', 'x', pale],
      ['B3', 'y', pale],
    ]),
  ).toEqual([
    [
      'low_contrast',
      1,
      1,
      expect.stringMatching(/^2 cells .* 1\.9:1 \(#BBBBBB on #FFFFFF\).* 4\.5:1/),
    ],
  ])
  // black, as nothing else is said, on a dark fill; large text needs less
  const grey = { color: '#808080' }
  expect(
    cellsOf([
      ['A1', 'x', { fill: '#1F3864' }],
      ['A2', 'x', { ...grey, size: 18 }],
      ['A3', 'x', { ...grey, size: 14, bold: true }],
      ['A4', 'x', { ...grey, size: 14 }],
    ]).map(([, row]) => row),
  ).toEqual([0, 3])
  // the number format has the last word on the colour, a table's style on the fill
  expect(
    cellsOf(
      [
        ['A1', 5, { ...pale, format: '[Blue]0' }],
        ['A2', 5, { ...pale, format: ';;;' }],
        ['B2', 'x', { color: '#FFFFFF' }],
        ['A3', 'x', { color: 'rgb(1,2,3)' }],
      ],
      ['B1:C9'],
    ),
  ).toEqual([])
})

it('a negative number needs more than red', () => {
  const red = { format: '#,##0;[Red]#,##0' }
  expect(
    cellsOf([
      ['A1', 5, red],
      ['A2', -5, red],
      ['A3', -6, red],
    ]),
  ).toEqual([['red_negatives', 1, 0, expect.stringMatching(/^2 cells .* only the colour red/)]])
  for (const format of ['0;[Red]-0', '0_);[Red](0)', '0', '0;0', '[Red]0', '0;[Red]"minus "0'])
    expect(cellsOf([['A1', -5, { format }]]), format).toEqual([])
})
