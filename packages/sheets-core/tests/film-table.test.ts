// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { filmTable } from '../src/film-table'
import { useRegionFormats } from '../src/region-formats'

afterEach(() => useRegionFormats(undefined))

const same = (grid: unknown[][], format: string, from = [1, 1]) =>
  grid.map((row, r) => row.map((_, c) => (r >= from[0]! && c >= from[1]! ? format : undefined)))

describe('the table of a chart film (docs/spec/data-film.md)', () => {
  it('years above and names beside', () => {
    // taller than wide with a named corner: the chart code reads the years as data
    const grid = [
      ['Country', 2021, 2022],
      ['A', 1, 2],
      ['B', 3, 4],
      ['C', 5, 6],
      ['D', 7, 8],
    ]
    expect(filmTable(grid)).toMatchObject({
      names: ['A', 'B', 'C', 'D'],
      periods: ['2021', '2022'],
      values: [
        [1, 2],
        [3, 4],
        [5, 6],
        [7, 8],
      ],
      along: 'columns',
    })
  })

  it('periods down the first column', () => {
    const grid = [
      ['Month', 'North', 'South'],
      ['Jan', 1, 4],
      ['Feb', 2, 5],
      ['Mar', 3, 6],
    ]
    expect(filmTable(grid)).toMatchObject({
      names: ['North', 'South'],
      periods: ['Jan', 'Feb', 'Mar'],
      values: [
        [1, 2, 3],
        [4, 5, 6],
      ],
      along: 'rows',
    })
    // and as the user asks
    expect(filmTable(grid, { periods: 'columns' })?.names).toEqual(['Jan', 'Feb', 'Mar'])
    const years = [
      ['Year', 'A', 'B'],
      [2020, 1, 4],
      [2021, 2, 5],
      [2022, 3, 6],
      [2023, 3, 6],
    ]
    expect(filmTable(years)).toMatchObject({ names: ['A', 'B'], along: 'rows' })
    // as many columns as rows: the years are still no amounts
    const few = [
      ['Year', 'Sales', 'Cost'],
      [2024, 5, 4],
      [2025, 9, 6],
    ]
    expect(filmTable(few)).toMatchObject({
      names: ['Sales', 'Cost'],
      periods: ['2024', '2025'],
      values: [
        [5, 9],
        [4, 6],
      ],
    })
  })

  it('dates read as the cell shows them', () => {
    const grid = [
      ['', 45292, 45323],
      ['A', 1, 2],
    ]
    const formats = [[undefined, 'm/d/yyyy', 'm/d/yyyy']]
    expect(filmTable(grid, { formats })?.periods).toEqual(['1/1/2024', '2/1/2024'])
    useRegionFormats('DE', true)
    const short = [[undefined, 'mm-dd-yy', 'mmm yyyy']]
    expect(filmTable(grid, { formats: short })?.periods[1]).toMatch(/^Feb\.? 2024$/)
  })

  it('one value column is one period', () => {
    const grid = [
      ['Fruit', 'Sold'],
      ['Apples', 5],
      ['Pears', 3],
      ['Figs', 1],
    ]
    expect(filmTable(grid)).toMatchObject({
      names: ['Apples', 'Pears', 'Figs'],
      periods: [''],
      title: 'Sold',
    })
    expect(
      filmTable([
        ['Fruit', '2023'],
        ['Apples', 5],
        ['Pears', 3],
      ]),
    ).toMatchObject({ periods: ['2023'] })
  })

  it('more than 12 names are all read', () => {
    const grid = [
      ['Name', 2020, 2021],
      ...Array.from({ length: 30 }, (_, i) => [`N${i}`, i, i + 1]),
    ]
    expect(filmTable(grid)?.names).toHaveLength(30)
  })

  it('errors and blanks are gaps', () => {
    const grid = [
      ['', 'Q1 2024', 'Q2 2024', 'Q3 2024'],
      ['A', 1, '#N/A', 3],
      ['B', '', 5, null],
      ['note', 'none', '', null],
    ]
    expect(filmTable(grid)).toMatchObject({
      names: ['A', 'B'],
      values: [
        [1, null, 3],
        [null, 5, null],
      ],
    })
    expect(filmTable([['a', 'b']])).toBeNull()
  })

  it('the unit comes from the number format', () => {
    const grid = [
      ['', '2020', '2021'],
      ['A', 1234.5, 2],
      ['B', 1, 2],
    ]
    const unit = (format: string) => filmTable(grid, { formats: same(grid, format) })?.unit
    expect(unit('$#,##0.00')).toEqual({ prefix: '$', decimals: 2 })
    expect(unit('#,##0 "km"')).toEqual({ suffix: ' km', decimals: 0 })
    expect(unit('0.0%')).toEqual({ percent: true, decimals: 1 })
    expect(unit('#,##0,"K"')).toEqual({ decimals: 0 })
    expect(unit('General')).toEqual({})
    expect(unit('[$€-407] #,##0')).toMatchObject({ prefix: '€' })
    expect(unit('#,##0.00_);(#,##0.00)')).toEqual({ decimals: 2 })
  })

  it('a long table: a name, a point in time and a value in each row', () => {
    const grid = [
      ['City', 'Year', 'Stays'],
      ['Porto', 2022, 6],
      ['Lisbon', 2023, 5],
      ['Lisbon', 2021, 4],
      ['Porto', 2023, 3],
      ['Lisbon', 2022, null],
      ['', 2022, 9],
    ]
    expect(filmTable(grid)).toEqual({
      names: ['Porto', 'Lisbon'],
      periods: ['2021', '2022', '2023'],
      values: [
        [null, 6, 3],
        [4, null, 5],
      ],
      unit: {},
      along: 'rows',
      title: 'Stays',
      left: { hidden: 0, totals: 0, summed: 0, unnamed: 1 },
    })
    expect(filmTable(grid, { periods: 'columns' })).toMatchObject({
      names: ['2021', '2022', '2023'],
      periods: ['Porto', 'Lisbon'],
      along: 'columns',
    })
    // the date first, no heading, months in the year's order
    const months = [
      ['Feb', 'A', 2],
      ['Mar', 'A', 3],
      ['Jan', 'B', 4],
      ['Jan', 'A', 1],
      ['Feb', 'B', 5],
    ]
    expect(filmTable(months)).toMatchObject({
      names: ['A', 'B'],
      periods: ['Jan', 'Feb', 'Mar'],
      values: [
        [1, 2, 3],
        [4, 5, null],
      ],
    })
  })

  it('dates of a long table are sorted, and values of one name and date are added', () => {
    const grid = [
      ['Day', 'Shop', 'Sold'],
      [45323, 'A', 10],
      [45292, 'A', 1],
      [45293, 'A', 2],
      [45292, 'B', 5],
      [45323, 'B', 7],
    ]
    const formats = grid.map((_, r) => [
      r ? 'mmm yyyy' : undefined,
      undefined,
      r ? '$0' : undefined,
    ])
    const table = filmTable(grid, { formats })
    expect(table).toMatchObject({
      names: ['A', 'B'],
      values: [
        [3, 10],
        [5, 7],
      ],
      unit: { prefix: '$', decimals: 0 },
      left: { summed: 1 },
    })
    expect(table?.periods[1]).toMatch(/^Feb\.? 2024$/)
  })

  it('months without a year of two years stay apart', () => {
    const grid = [
      ['Month', 'Shop', 'Sold'],
      [45292, 'A', 10], // January 2024
      [44927, 'A', 1], // January 2023
      [44958, 'A', 2],
      [44928, 'A', 4],
    ]
    const formats = grid.map((_, r) => [r ? 'mmm' : undefined, undefined, undefined])
    const table = filmTable(grid, { formats })
    expect(table).toMatchObject({ values: [[5, 2, 10]], left: { summed: 1 } })
    expect(table?.periods.map((p) => p.replace('.', ''))).toEqual([
      'Jan 2023',
      'Feb 2023',
      'Jan 2024',
    ])
    // one year: as the cells show them
    const one = filmTable(
      grid.filter((_, r) => r !== 1),
      { formats: formats.slice(1) },
    )
    expect(one?.periods.map((p) => p.replace('.', ''))).toEqual(['Jan', 'Feb'])
  })

  it('a table of three columns that is not long is read as before', () => {
    const founded = [
      ['City', 'Founded', 'People'],
      ['Lisbon', 1950, 5],
      ['Porto', 1960, 3],
      ['Faro', 1970, 2],
    ]
    expect(filmTable(founded)?.names).toEqual(['Lisbon', 'Porto', 'Faro'])
    const months = [
      ['Month', 'North', 'South'],
      ['Jan', 1, 4],
      ['Feb', 1, 5],
      ['Mar', 1, 6],
    ]
    expect(filmTable(months)?.names).toEqual(['North', 'South'])
  })

  it('totals are left out, unless nothing else is there', () => {
    const grid = [
      ['', '2021', '2022', 'Total'],
      ['Lisbon', 1, 2, 3],
      ['North Total', 1, 2, 3],
      ['Totality', 3, 4, 7],
      ['Gesamt:', 4, 6, 10],
    ]
    expect(filmTable(grid)).toMatchObject({
      names: ['Lisbon', 'Totality'],
      periods: ['2021', '2022'],
      left: { totals: 3 },
    })
    const sums = [
      ['City', 'Total'],
      ['Lisbon', 5],
      ['Porto', 3],
    ]
    expect(filmTable(sums)).toMatchObject({ names: ['Lisbon', 'Porto'], left: { totals: 0 } })
    const long = [
      ['City', 'Year', 'Stays'],
      ['Lisbon', 2021, 4],
      ['Lisbon', 2022, 5],
      ['合計', 2022, 9],
    ]
    expect(filmTable(long)).toMatchObject({ names: ['Lisbon'], left: { totals: 1 } })
  })

  it('hidden rows and columns are left out', () => {
    const grid = [
      ['City', '2021', '2022', '2023'],
      ['Lisbon', 1, 2, 3],
      ['Porto', 4, 5, 6],
      ['Faro', 7, 8, 9],
      [null, null, null, null],
    ]
    expect(filmTable(grid, { hidden: { rows: [2, 4], columns: [1] } })).toMatchObject({
      names: ['Lisbon', 'Faro'],
      periods: ['2022', '2023'],
      values: [
        [2, 3],
        [8, 9],
      ],
      left: { hidden: 2 },
    })
    expect(filmTable(grid, { hidden: { rows: [0, 1, 2, 3, 4], columns: [] } })).toBeNull()
  })
})
