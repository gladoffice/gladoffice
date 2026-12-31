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
import {
  cacheDate,
  cacheDateSerial,
  sharedItemsXml,
  unlistedItemsXml,
} from '../src/glad/pivot-cache-items'
import { onSource, PivotMembers } from '../src/glad/pivot-members'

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
    expect(shown.slice(0, -1).map(([label]) => label)).toEqual([9, 10, 'east', 'West', 'TRUE', ''])
  })

  it('a logical value and its name are two members', () => {
    const { source, definition, shown } = made([
      [true, 1],
      ['TRUE', 2],
      ['true', 4],
    ])
    expect(shown.slice(0, -1)).toEqual([
      ['TRUE', 6],
      ['TRUE', 1],
    ])
    expect(growPivotDefinition(definition, source).grown).toBe(false)
    expect(values(recomputePivotData(definition, source).data)).toEqual([6, 1, 7])
  })

  it('a cell of spaces only, new since, is not blank, as when the PivotTable is made', () => {
    const { source, definition } = made([[null, 1]])
    const { definition: grown } = growPivotDefinition(definition, [...source, [' ', 2]])
    expect(grown.fields[0]!.sharedItems).toEqual([null, ' '])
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

  it('a number is found by its value alone, a date to the second', () => {
    const none = undefined
    const members = new PivotMembers([7, 'East', null])
    expect([7, '7', '7.00', 'EAST', 'East ', '', none].map((v) => members.indexOf(v))).toEqual([
      0,
      none,
      none,
      1,
      none,
      2,
      2,
    ])
    const dates = new PivotMembers([45292.5], true)
    expect(dates.indexOf(45292.5 + 1e-7)).toBe(0)
    expect(dates.indexOf(45292.5 + 1 / 86_400)).toBe(none)
  })

  it('equal numbers in two formats are one member, in the format of the first', () => {
    const rows: Cell[][] = [
      ['Code', 'Sales'],
      [7, 1],
      ['007', 2],
      [7, 4],
    ]
    const spec = { rowFields: ['Code'], values: [sum] }
    const layout = buildPivotLayout(rows, spec, undefined, ['000'])
    expect(layout.matrix.slice(1, -1)).toEqual([
      [7, 5],
      ['007', 2],
    ])
    expect(layout.numberFormats).toEqual([{ columnOffset: 0, format: '000' }])
    expect(layout.definition.rowItems).toEqual([7, '007'])
  })

  it('a date is in the cache as the day it is, in both date systems', () => {
    for (const [serial, date1904, text] of [
      [45292, false, '2024-01-01T00:00:00'],
      [45292.75, false, '2024-01-01T18:00:00'],
      [43830, true, '2024-01-01T00:00:00'],
      [1, false, '1900-01-01T00:00:00'],
      [59, false, '1900-02-28T00:00:00'],
      [61, false, '1900-03-01T00:00:00'],
      [0.25, false, '1899-12-30T06:00:00'],
      [0, true, '1904-01-01T00:00:00'],
    ] as const) {
      expect(cacheDate(serial, date1904)).toBe(text)
      expect(cacheDateSerial(text, date1904)).toBeCloseTo(serial, 9)
    }
    for (const none of [60, -1, 2_958_466]) expect(cacheDate(none, false)).toBeUndefined()
  })

  it('a field with a number that is no date is written with numbers', () => {
    expect(sharedItemsXml([45292, null], true, false)).toBe(
      '<sharedItems containsNonDate="0" containsDate="1" containsString="0" containsBlank="1" minDate="2024-01-01T00:00:00" maxDate="2024-01-02T00:00:00" count="2"><d v="2024-01-01T00:00:00"/><m/></sharedItems>',
    )
    expect(sharedItemsXml([45292.75], true, false)).toContain('maxDate="2024-01-01T18:00:00"')
    expect(sharedItemsXml([null], false, false)).toBe(
      '<sharedItems containsNonDate="0" containsString="0" containsBlank="1" count="1"><m/></sharedItems>',
    )
    expect(sharedItemsXml([-1, 45292], true, false)).toContain('<n v="-1"/><n v="45292"/>')
    expect(sharedItemsXml([true, 'a'], false, false)).toBe(
      '<sharedItems containsMixedTypes="1" count="2"><b v="1"/><s v="a"/></sharedItems>',
    )
  })

  it('a field with its values in the records alone says of which kinds they are', () => {
    expect(unlistedItemsXml([1, 2.5])).toBe(
      '<sharedItems containsSemiMixedTypes="0" containsString="0" containsNumber="1" minValue="1" maxValue="2.5"/>',
    )
    expect(unlistedItemsXml(['a', 'b'])).toBe('<sharedItems/>')
    expect(unlistedItemsXml([null, 2, null, 2])).toBe(
      '<sharedItems containsString="0" containsBlank="1" containsNumber="1" containsInteger="1" minValue="2" maxValue="2"/>',
    )
    expect(unlistedItemsXml(['a', 3, null])).toBe(
      '<sharedItems containsBlank="1" containsMixedTypes="1" containsNumber="1" containsInteger="1" minValue="3" maxValue="3"/>',
    )
  })

  describe('a file whose members are the texts that cells showed', () => {
    const caption = (value: Cell, format?: string) =>
      typeof value === 'number' && format === '0.00' ? value.toFixed(2) : String(value ?? '')
    const old = (items: string[], rows: Row[], formats: string[]) => {
      const { source, definition } = made(rows)
      const field = { name: 'Code', sharedItems: items }
      const read = { ...definition, captionMembers: true, fields: [field, definition.fields[1]!] }
      const grid = formats.map((format) => [format, 'General'])
      return onSource(read, source, [['Code', 'Sales'], ...grid], caption).fields[0]!
    }

    it('takes the values of its source, each in its place', () => {
      const rows: Row[] = [
        [7, 1],
        ['East', 2],
        [8, 4],
      ]
      const field = old(['East', '7.00', '8', 'gone'], rows, ['0.00', 'General', 'General'])
      expect(field).toEqual({ name: 'Code', numFmt: '0.00', sharedItems: ['East', 7, 8, 'gone'] })
    })

    it.each([
      ['the editor', ['1', '0', 'East']],
      ['the CLI', ['true', 'false', 'East']],
    ])('finds the logical values that %s saved', (_who, items) => {
      const rows: Row[] = [
        [true, 1],
        [false, 2],
        ['East', 4],
      ]
      const field = old(items, rows, ['General', 'General', 'General'])
      expect(field.sharedItems).toEqual([true, false, 'East'])
    })

    it('is refused where one of them stands for two values', () => {
      const two: Row[] = [
        [7, 1],
        ['7.00', 2],
      ]
      expect(() => old(['7.00'], two, ['0.00', 'General'])).toThrow('"7.00" is not one value')
      const both: Row[] = [
        [1, 1],
        [true, 2],
      ]
      expect(() => old(['1'], both, ['General', 'General'])).toThrow('is not one value')
      const again: Row[] = [
        [7, 1],
        [7, 2],
      ]
      expect(() => old(['7', '7.00'], again, ['General', '0.00'])).toThrow('is not one value')
    })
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
