// SPDX-License-Identifier: Apache-2.0
// What a refresh or a slicer changed is written into the PivotTable parts the file has
// (docs/spec/editors/spreadsheet-screen.md, A new PivotTable).
import { expect, it } from 'vitest'
import {
  applyPivotSlicer,
  growPivotDefinition,
  recomputePivotData,
} from '../src/domain/pivot-engine'
import { parsePivotDefinition, type PivotDefinition } from '../src/gateway/xlsx-pivot'
import { onSource } from '../src/glad/pivot-members'
import { pivotRefreshLayout } from '../src/glad/pivot-definition'
import { patchPivotParts } from '../src/glad/pivot-patch'
import { partsOf, PIVOT, planOf } from './deleted-content-kit'

const TABLE = 'xl/pivotTables/pivotTable1.xml'
const CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml'
type SourceCell = string | number | boolean | null
const HEADER = ['Region', 'Product', 'Quarter', 'Sales']
const REGIONS = ['East', 'North', 'South', 'West']
const PRODUCTS = ['Dock', 'Laptop', 'Monitor']
const ROWS: SourceCell[][] = REGIONS.flatMap((region) =>
  PRODUCTS.map((product, at) => [region, product, `Q${at + 1}`, 10]),
)
const parts = await partsOf(PIVOT)
const [table, cache] = [parts.get(TABLE)!, parts.get(CACHE)!]
const read = ({ table, cache }: { table: string; cache: string }) =>
  parsePivotDefinition(table, cache)
const patch = (definition: PivotDefinition, from = { table, cache }) =>
  patchPivotParts(from.table, from.cache, pivotRefreshLayout(definition))!

it('writes the members, the hidden ones and the lines, and nothing else', () => {
  const grown = growPivotDefinition(read({ table, cache }), [
    HEADER,
    ...ROWS,
    ['Mid & "West"', 'Tablet', 'Q1', 7],
  ]).definition
  const next = applyPivotSlicer(grown, [HEADER, ...ROWS], 1, [0, 2, 3])
  const out = patch(next)
  expect(read(out)).toEqual(next)
  expect(out.cache).toBe(
    cache
      .replace(
        '<sharedItems count="4"><s v="East"/><s v="North"/><s v="South"/><s v="West"/>',
        '<sharedItems count="5"><s v="East"/><s v="North"/><s v="South"/><s v="West"/><s v="Mid &amp; &quot;West&quot;"/>',
      )
      .replace(
        '<sharedItems count="3"><s v="Dock"/><s v="Laptop"/><s v="Monitor"/>',
        '<sharedItems count="4"><s v="Dock"/><s v="Laptop"/><s v="Monitor"/><s v="Tablet"/>',
      ),
  )
  expect(out.table).toBe(
    table
      .replace(
        '<items count="5"><item x="0"/><item x="1"/><item x="2"/><item x="3"/><item t="default"/>',
        '<items count="6"><item x="0"/><item x="1"/><item x="2"/><item x="3"/><item x="4"/><item t="default"/>',
      )
      .replace(
        '<items count="4"><item x="0"/><item x="1"/><item x="2"/><item t="default"/>',
        '<items count="5"><item x="0"/><item x="1" h="1"/><item x="2"/><item x="3"/><item t="default"/>',
      )
      .replace(
        '<rowItems count="5"><i><x/></i><i><x v="1"/></i><i><x v="2"/></i><i><x v="3"/></i>',
        '<rowItems count="6"><i><x/></i><i><x v="1"/></i><i><x v="2"/></i><i><x v="3"/></i><i><x v="4"/></i>',
      )
      .replace(
        '<colItems count="4"><i><x/></i><i><x v="1"/></i><i><x v="2"/></i>',
        '<colItems count="4"><i><x/></i><i><x v="2"/></i><i><x v="3"/></i>',
      ),
  )
  expect(patch(next, out)).toEqual(out)
})

it('all shown again, the parts are those of the file', () => {
  const source = [HEADER, ...ROWS]
  const hidden = applyPivotSlicer(read({ table, cache }), source, 0, [1])
  const out = patch(hidden)
  expect(out.table).not.toBe(table)
  expect(patch(applyPivotSlicer(hidden, source, 0, null), out)).toEqual({ table, cache })
})

it('a report filter that hides members may show several of them', () => {
  const hidden = applyPivotSlicer(read({ table, cache }), [HEADER, ...ROWS], 2, [0, 1])
  const out = patch(hidden)
  expect(read(out)).toEqual(hidden)
  expect(out.table).toContain('axis="axisPage" showAll="0" multipleItemSelectionAllowed="1"')
})

it('two levels with subtotals and two values keep their lines', () => {
  const two = table
    .replace(/<rowFields[^]*<\/colItems>/, () =>
      [
        '<rowFields count="2"><field x="0"/><field x="1"/></rowFields>',
        '<rowItems count="3"><i><x/><x/></i><i t="default"><x/></i><i t="grand"><x/></i></rowItems>',
        '<colFields count="1"><field x="-2"/></colFields>',
        '<colItems count="2"><i><x/></i><i i="1"><x v="1"/></i></colItems>',
      ].join(''),
    )
    .replace('axis="axisCol"', 'axis="axisRow"')
  const from = { table: two, cache }
  const next = growPivotDefinition(read(from), [
    HEADER,
    ...ROWS,
    ['Centre', 'Dock', 'Q1', 7],
  ]).definition
  expect(next.rowLines.length).toBe(1 + 4 * 4 + 2)
  const out = patch(next, from)
  expect(read(out)).toEqual(next)
  expect(out.table).toContain('<i><x/><x/></i><i r="1"><x v="1"/></i><i r="1"><x v="2"/></i>')
  expect(out.table).toContain('<colItems count="2"><i><x/></i><i i="1"><x v="1"/></i></colItems>')
})

it('says of which kinds the members are now', () => {
  const numbers = {
    table,
    cache: cache.replace(
      /<sharedItems count="4"><s v="East"[^]*?<\/sharedItems>/,
      '<sharedItems containsSemiMixedTypes="0" containsString="0" containsNumber="1" containsInteger="1" minValue="1" maxValue="4" count="4"><n v="1"/><n v="2"/><n v="3"/><n v="4"/></sharedItems>',
    ),
  }
  const grow = (...added: SourceCell[]) => {
    const rows = [1, 2, 3, 4, ...added].map((region) => [region, 'Dock', 'Q1', 1])
    return patch(growPivotDefinition(read(numbers), [HEADER, ...rows]).definition, numbers).cache
  }
  expect(grow(7.5)).toContain(
    '<sharedItems containsSemiMixedTypes="0" containsString="0" containsNumber="1" minValue="1" maxValue="7.5" count="5">',
  )
  expect(grow('late', null)).toContain(
    '<sharedItems containsNumber="1" containsInteger="1" minValue="1" maxValue="4" count="6" containsBlank="1" containsMixedTypes="1"><n v="1"/><n v="2"/><n v="3"/><n v="4"/><s v="late"/><m/>',
  )
})

const REGION_ITEMS = /<sharedItems count="4"><s v="East"[^]*?<\/sharedItems>/
const regions = (items: string) => ({ table, cache: cache.replace(REGION_ITEMS, () => items) })

it('a new date joins those of the file as a date', () => {
  const four = [5, 6, 7, 8].map((day) => `<d v="2026-01-0${day}T00:00:00"/>`).join('')
  const from = regions(
    `<sharedItems containsSemiMixedTypes="0" containsNonDate="0" containsDate="1" containsString="0" minDate="2026-01-05T00:00:00" maxDate="2026-01-08T00:00:00" count="4">${four}</sharedItems>`,
  )
  const days = [46027, 46028, 46029, 46030]
  expect(read(from).fields[0]).toMatchObject({ dates: true, sharedItems: days })
  const grow = (...added: SourceCell[]) => {
    const rows = [...days, ...added].map((day) => [day, 'Dock', 'Q1', 1])
    return growPivotDefinition(read(from), [HEADER, ...rows]).definition
  }
  const next = grow(46031.5)
  const out = patch(next, from)
  expect(out.cache).toContain(`count="5">${four}<d v="2026-01-09T12:00:00"/></sharedItems>`)
  expect(out.cache).toContain('maxDate="2026-01-09T12:00:00"')
  expect(read(out)).toEqual(next)
  // no date of Excel's: the parts stay as they are
  expect(patchPivotParts(table, from.cache, pivotRefreshLayout(grow(-5)))).toBeNull()
})

it('dates beside plain numbers, and a new item beside error values, are refused', () => {
  const mixed = regions(
    '<sharedItems count="2"><d v="2026-01-05T00:00:00"/><n v="7"/></sharedItems>',
  )
  expect(read(mixed).unsupported.join()).toContain('dates and plain numbers')
  const errors = regions(
    '<sharedItems count="4"><s v="East"/><e v="#N/A"/><s v="South"/><s v="West"/></sharedItems>',
  )
  const source = [HEADER, ...ROWS.filter(([region]) => region !== 'North')]
  expect(growPivotDefinition(read(errors), source).grown).toBe(false)
  expect(() => growPivotDefinition(read(errors), [...source, ['Mid', 'Dock', 'Q1', 1]])).toThrow(
    'has error values',
  )
})

it('a file with the texts that cells showed gets the values in their place', () => {
  const by = (name: string, items: string) => ({
    table,
    cache: regions(items).cache.replace(/ refreshedBy="[^"]*"/, ` refreshedBy="${name}"`),
  })
  const from = by(
    'gladoffice',
    '<sharedItems count="4"><s v="7.00"/><s v="North"/><s v="South"/><s v="West"/></sharedItems>',
  )
  const source = [
    HEADER,
    ...ROWS.map(([region, ...rest]) => [region === 'East' ? 7 : region!, ...rest]),
  ]
  const formats = source.map((row) => row.map((_, column) => (column === 0 ? '0.00' : 'General')))
  const known = onSource(read(from), source, formats, (value, format) =>
    typeof value === 'number' && format === '0.00' ? value.toFixed(2) : String(value),
  )
  const { definition } = growPivotDefinition(known, [...source, ['Mid', 'Dock', 'Q1', 1]])
  const out = patch(definition, from)
  expect(out.cache).toContain('<n v="7"/><s v="North"/><s v="South"/><s v="West"/><s v="Mid"/>')
  expect(out.cache).toContain('refreshedBy="GladOffice"')
  expect(read(out).captionMembers).toBeUndefined()
  // a file of Excel's never has a member changed
  const excel = by('Ann', '<sharedItems count="1"><s v="7.00"/></sharedItems>')
  expect(patchPivotParts(table, excel.cache, pivotRefreshLayout(definition))).toBeNull()
})

it('parts without a place for it get the area alone, and the save goes on', async () => {
  const list = /<items count="5">[^]*?<\/items>/
  const bare = table.replace(list, '')
  expect(patchPivotParts(bare, cache, pivotRefreshLayout(read({ table, cache })))).toBeNull()

  const layout = pivotRefreshLayout(
    growPivotDefinition(read({ table, cache }), [HEADER, ...ROWS, ['Mid', 'Dock', 'Q1', 7]])
      .definition,
  )
  const update = { sheetName: 'Pivot', cachePath: CACHE, newOutputRef: 'A3:E10', layout }
  const { replaced } = await planOf(PIVOT, { refreshed: [CACHE], updates: [update] })
  expect(replaced.get(TABLE)).toContain('<location ref="A3:E10"')
  expect(replaced.get(TABLE)).toContain('<item x="4"/>')
  expect(replaced.get(CACHE)).toContain('refreshOnLoad="1"')
  expect(replaced.get(CACHE)).toContain('<s v="Mid"/></sharedItems>')
})

it('a control character pasted in a member stays readable', () => {
  const rows = [...ROWS, ['a\u000bb _x0041_', 'Dock', 'Q1', 7]]
  const next = growPivotDefinition(read({ table, cache }), [HEADER, ...rows]).definition
  const out = patch(next)
  expect(out.cache).toContain('<s v="a_x000B_b _x005F_x0041_"/>')
  expect(read(out)).toEqual(next)
})

it('a member that another PivotTable brought into the shared cache is new to this one', () => {
  const source = [HEADER, ...ROWS, ['Mid', 'Dock', 'Q1', 8]]
  const first = patch(growPivotDefinition(read({ table, cache }), source).definition)
  const second = { table, cache: first.cache }
  const { definition, grown } = growPivotDefinition(read(second), source)
  expect(grown).toBe(true)
  const { data } = recomputePivotData(definition, source)
  expect(data.map((line) => line.at(-1))).toEqual([30, 30, 30, 30, 8, 128])
  expect(patch(definition, second)).toEqual(first)
  expect(growPivotDefinition(definition, source).grown).toBe(false)
})

it('a slicer of another field leaves out what a filter of the file does', () => {
  const filter =
    '<filters count="1"><filter fld="0" type="captionEqual" evalOrder="-1" id="1" stringValue1="East"><autoFilter ref="A1"><filterColumn colId="0"><customFilters><customFilter val="East"/></customFilters></filterColumn></autoFilter></filter></filters>'
  const from = {
    cache,
    table: table
      .replace(
        /<rowItems[^]*<\/rowItems>/,
        '<rowItems count="2"><i><x/></i><i t="grand"><x/></i></rowItems>',
      )
      .replace('</pivotTableDefinition>', `${filter}</pivotTableDefinition>`),
  }
  const source = [HEADER, ...ROWS]
  const next = applyPivotSlicer(read(from), source, 1, [0])
  expect(recomputePivotData(next, source).data).toEqual([
    [10, 10],
    [10, 10],
  ])
  // the filter is said once, not once more on each member
  expect(patch(next, from).table).toContain('<item x="0"/><item x="1"/><item x="2"/>')
})

it('a slicer takes over from the one member a report filter shows', () => {
  const from = { cache, table: table.replace('fld="2" hier', 'fld="2" item="0" hier') }
  const source = [HEADER, ...ROWS]
  const next = applyPivotSlicer(read(from), source, 2, [1])
  expect(recomputePivotData(next, source).data.at(-1)).toEqual([null, 40, null, 40])
  const out = patch(next, from)
  expect(out.table).toContain('<pageField fld="2" hier="-1"/>')
  expect(read(out)).toEqual(next)
})
