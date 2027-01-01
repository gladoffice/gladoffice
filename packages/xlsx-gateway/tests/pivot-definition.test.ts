// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, A new PivotTable: the editor works on a new one as
// it will on the same one opened from its file.
import { expect, it } from 'vitest'
import { buildPivotLayout, type PivotLayoutSpec } from '../src/domain/pivot-layout'
import { growPivotDefinition } from '../src/domain/pivot-engine'
import { buildCacheDefinitionXml, buildPivotTableXml } from '../src/gateway/xlsx-pivot-add'
import { parsePivotDefinition } from '../src/gateway/xlsx-pivot'
import { newPivotDefinition, pivotWithDefinition } from '../src/glad/pivot-definition'

const GRID = [
  ['Region', 'Rep', 'Sales', 'Cost', 'Day'],
  ['East', 'Ann', 1, 5, 46000],
  ['East', 'Bob & Co', 2, 6, 46040],
  ['West', 'Ann', 4, 7, 46400],
  ['', 'Cy', 8, 8, 46401],
]
const sum = { field: 'Sales', agg: 'sum' } as const

const specs: Record<string, PivotLayoutSpec> = {
  'one level, one value': { rowFields: ['Region'], values: [sum] },
  'two row levels, two values with a caption and a format': {
    rowFields: ['Region', 'Rep'],
    values: [
      { ...sum, name: 'Sold', numFmt: '0.0' },
      { field: 'Cost', agg: 'max' },
    ],
  },
  'one column level': { rowFields: ['Region'], columnField: ['Rep'], values: [sum] },
  'two column levels': { rowFields: ['Region'], columnField: ['Rep', 'Day'], values: [sum] },
  'a report filter': {
    rowFields: ['Region'],
    pageFields: [{ field: 'Rep', item: 'Ann' }],
    values: [sum],
  },
  'a grouping, a filter and a base field': {
    rowFields: ['Day', 'Region'],
    groupings: [{ kind: 'date', field: 'Day', dateUnit: 'year' }],
    filters: [{ kind: 'label', field: 'Region', op: 'contains', value: 'st' }],
    values: [{ ...sum, showDataAs: 'percentOf', baseField: 'Region', baseItem: 'East' }],
  } as PivotLayoutSpec,
  'a calculated field': {
    rowFields: ['Region'],
    values: [sum, { field: 'Margin', agg: 'sum', formula: "'Sales' - 'Cost'" }],
  } as PivotLayoutSpec,
}

function add(spec: PivotLayoutSpec) {
  const { definition, height, width } = buildPivotLayout(GRID, spec, {
    subtotal: 'Total',
    grandTotal: 'Grand Total',
  })
  return {
    name: 'Pivot1',
    sourceArea: { startRow: 0, startColumn: 0, endRow: 4, endColumn: 4 },
    location: { startRow: 2, startColumn: 6, endRow: 1 + height, endColumn: 5 + width },
    ...definition,
  }
}
function reopened(made: ReturnType<typeof add>) {
  const addition = { ...made, worksheetPath: '', sourceSheetName: 'Data' }
  const formats = made.values.map(({ numFmt }) => numFmt)
  return parsePivotDefinition(
    buildPivotTableXml(1, addition, (pattern) => 200 + formats.indexOf(pattern)),
    buildCacheDefinitionXml('rId1', addition, 4),
    (id) => (id === 10 ? '0.00%' : formats[id - 200]),
  )
}

it.each(Object.keys(specs))('a new PivotTable reads as its file will: %s', (name) => {
  const made = add(specs[name]!)
  expect(newPivotDefinition(made, 'Data')).toEqual(reopened(made))
})

it.each(Object.keys(specs))('what a refresh finds is kept by a new PivotTable: %s', (name) => {
  const made = add(specs[name]!)
  const before = newPivotDefinition(made, 'Data')
  expect(newPivotDefinition(pivotWithDefinition(made, before, made.location), 'Data')).toEqual(
    before,
  )
  const { definition, grown } = growPivotDefinition(before, [
    ...GRID,
    ['Mistral', 'Dee', 3, 1, 47000],
  ])
  expect(grown).toBe(true)
  const kept = pivotWithDefinition(made, definition, made.location)
  expect(newPivotDefinition(kept, 'Data')).toEqual(definition)
  expect(reopened(kept)).toEqual(definition)
})

it('a field counted by its own members is laid out and a value too', () => {
  const made = add({ rowFields: ['Rep'], values: [{ field: 'Rep', agg: 'count' }] })
  const addition = { ...made, worksheetPath: '', sourceSheetName: 'Data' }
  expect(buildPivotTableXml(1, addition)).toContain(
    '<pivotField axis="axisRow" dataField="1" showAll="0">',
  )
})

it('a field of dates keeps its number format and its days', () => {
  const { definition, height } = buildPivotLayout(
    GRID,
    { rowFields: ['Day'], values: [sum] },
    undefined,
    GRID[0]!.map((name) => (name === 'Day' ? 'd mmm yyyy' : undefined)),
  )
  const made = {
    name: 'Pivot1',
    sourceArea: { startRow: 0, startColumn: 0, endRow: 4, endColumn: 4 },
    location: { startRow: 2, startColumn: 6, endRow: 1 + height, endColumn: 7 },
    ...definition,
  }
  const addition = { ...made, worksheetPath: '', sourceSheetName: 'Data' }
  const cache = buildCacheDefinitionXml('rId1', addition, 4, () => 201)
  expect(cache).toContain('<cacheField name="Day" numFmtId="201"><sharedItems')
  expect(cache).toContain('<d v="2025-12-09T00:00:00"/>')
  const table = buildPivotTableXml(1, addition, () => 201)
  expect(table).toContain('<pivotField axis="axisRow" numFmtId="201" showAll="0">')
  const file = parsePivotDefinition(table, cache, () => 'd mmm yyyy')
  expect(file).toEqual(newPivotDefinition(made, 'Data'))
  expect(file.fields[4]).toMatchObject({
    numFmt: 'd mmm yyyy',
    sharedItems: [46000, 46040, 46400, 46401],
  })
})
