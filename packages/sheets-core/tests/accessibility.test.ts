// SPDX-License-Identifier: Apache-2.0
// The accessibility check of workbooks (docs/spec/document-accessibility.md, Part E).
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { expect, it } from 'vitest'
import { checkSheets, type SheetFacts } from '../src/accessibility'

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
