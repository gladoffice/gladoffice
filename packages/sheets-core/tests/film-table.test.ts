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
})
