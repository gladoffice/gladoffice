// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, A new PivotTable: its members are the same when it is
// made, refreshed and filtered.
import { describe, expect, it } from 'vitest'
import {
  applyPivotSlicer,
  growPivotDefinition,
  recomputePivotData,
} from '../src/domain/pivot-engine'
import { buildPivotLayout, type PivotLayoutSpec } from '../src/domain/pivot-layout'
import { newPivotDefinition } from '../src/glad/pivot-definition'
import { PivotMembers } from '../src/glad/pivot-members'

type Cell = string | number | boolean | null
type Row = [Cell, number]
const sum = { field: 'Sales', agg: 'sum' } as const

function made(rows: Row[], spec: Partial<PivotLayoutSpec> = {}) {
  const source: Cell[][] = [['Code', 'Sales'], ...rows]
  const layout = buildPivotLayout(source, { rowFields: ['Code'], values: [sum], ...spec })
  const definition = newPivotDefinition(
    {
      name: 'Pivot1',
      sourceArea: { startRow: 0, startColumn: 0, endRow: rows.length, endColumn: 1 },
      location: { startRow: 0, startColumn: 5, endRow: layout.height - 1, endColumn: 6 },
      ...layout.definition,
    },
    'Data',
  )
  return { source, definition, shown: layout.matrix.slice(1) }
}
const values = (lines: readonly (readonly unknown[])[]) => lines.map((line) => line.at(-1))

describe('PivotTable members', () => {
  it('texts that differ only in case are one member, named as the first is written', () => {
    const { source, definition, shown } = made([
      ['East', 1],
      ['west', 2],
      ['east', 4],
      ['WEST', 8],
    ])
    expect(shown.slice(0, -1)).toEqual([
      ['East', 5],
      ['west', 10],
    ])
    expect(growPivotDefinition(definition, source).grown).toBe(false)
    expect(recomputePivotData(definition, source).data).toEqual([[5], [10], [15]])
  })

  it('"007", 7 and a space behind are members of their own, and Refresh keeps their sums', () => {
    const { source, definition, shown } = made([
      ['007', 1],
      [7, 2],
      ['East', 4],
      ['East ', 8],
      [null, 16],
    ])
    expect(values(shown)).toEqual([2, 1, 4, 8, 16, 31])
    expect(growPivotDefinition(definition, source).grown).toBe(false)
    expect(values(recomputePivotData(definition, source).data)).toEqual(values(shown))
    const without = applyPivotSlicer(definition, source, 0, [1, 2, 3, 4])
    expect(values(recomputePivotData(without, source).data)).toEqual([1, 4, 8, 16, 29])
  })

  it('the members of a new PivotTable are in order', () => {
    const { shown } = made([
      [null, 1],
      ['West', 1],
      [true, 1],
      ['east', 1],
      [10, 1],
      [9, 1],
    ])
    expect(shown.slice(0, -1).map(([label]) => label)).toEqual([
      '9',
      '10',
      'east',
      'West',
      'true',
      '',
    ])
  })

  it('a logical value and its name in any case are one member', () => {
    const { source, definition, shown } = made([
      [true, 1],
      ['TRUE', 2],
      ['true', 4],
    ])
    expect(values(shown)).toEqual([7, 7])
    expect(values(recomputePivotData(definition, source).data)).toEqual([7, 7])
  })

  it('a cell of spaces only, new since, is not blank, as when the PivotTable is made', () => {
    const { source, definition } = made([[null, 1]])
    const { definition: grown } = growPivotDefinition(definition, [...source, [' ', 2]])
    expect(grown.fields[0]!.sharedItems).toEqual(['', ' '])
  })

  it('a file that has one member twice by its case adds up to its grand total', () => {
    const { source, definition } = made([
      ['East', 1],
      ['other', 2],
    ])
    source[2]![0] = 'east'
    const fields = definition.fields.map((field, at) =>
      at === 0 ? { ...field, sharedItems: ['East', 'east'] } : field,
    )
    expect(values(recomputePivotData({ ...definition, fields }, source).data)).toEqual([1, 2, 3])
  })

  it('a member whose cells have another number format since is still found', () => {
    const members = new PivotMembers([7, 'East', null])
    expect(['7.00', '7', 'EAST', '', undefined, 'North'].map((v) => members.indexOf(v))).toEqual([
      0,
      0,
      1,
      2,
      2,
      undefined,
    ])
  })

  it('a report filter and a base item are found in any case', () => {
    const rows: Row[] = [
      ['East', 1],
      ['east', 2],
      ['West', 6],
    ]
    const page = buildPivotLayout([['Code', 'Sales'], ...rows], {
      rowFields: ['Sales'],
      pageFields: [{ field: 'Code', item: 'east' }],
      values: [sum],
    })
    expect(page.matrix.at(-1)?.at(-1)).toBe(3)
    const base = made(rows, {
      values: [{ ...sum, showDataAs: 'percentOf', baseField: 'Code', baseItem: 'east' }],
    })
    expect(values(base.shown).slice(0, 2)).toEqual([1, 2])
  })
})
