// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { customFilters, customFiltersMatch } from '../src/filter-conditions'

describe('filter conditions (docs/spec/sheets-agent.md, Filter by condition)', () => {
  it("matches the editor's custom filter on numbers, text and wildcards", () => {
    const over100 = customFilters({ filters: [{ operator: 'greaterThan', value: '100' }] })
    expect(over100).toEqual({ and: false, filters: [{ operator: 'greaterThan', val: '100' }] })
    const cells = [150, 100, '150', null, true]
    expect(cells.map((cell) => customFiltersMatch(over100, cell))).toEqual([
      true,
      false,
      false,
      false,
      false,
    ])

    const west = customFilters({ filters: [{ operator: 'equal', value: 'we*' }] })
    expect(
      ['West', 'western', 'East', null, 5].map((cell) => customFiltersMatch(west, cell)),
    ).toEqual([true, true, false, false, false])
    const five = customFilters({ filters: [{ operator: 'equal', value: '5' }] })
    expect([5, '5', 6].map((cell) => customFiltersMatch(five, cell))).toEqual([true, true, false])
    const blank = customFilters({ filters: [{ operator: 'equal', value: '' }] })
    expect([null, '', 'x'].map((cell) => customFiltersMatch(blank, cell))).toEqual([
      true,
      true,
      false,
    ])

    const open = customFilters({ filters: [{ operator: 'notEqual', value: 'Closed' }] })
    expect(['Open', 'Closed', null].map((cell) => customFiltersMatch(open, cell))).toEqual([
      true,
      false,
      true,
    ])
    const notFive = customFilters({ filters: [{ operator: 'notEqual', value: '5' }] })
    expect([5, 6, 'x'].map((cell) => customFiltersMatch(notFive, cell))).toEqual([
      false,
      true,
      true,
    ])

    // what is not equal is what equal leaves out, a code (001) and a number as text too
    const shown = (value: string, cells: (string | number | null)[]) =>
      cells.filter((cell) =>
        customFiltersMatch(customFilters({ filters: [{ operator: 'notEqual', value }] }), cell),
      )
    expect(shown('001', ['001', '002', null])).toEqual(['002', null])
    expect(shown('5', ['5', 5, 6])).toEqual([6])
    expect(shown('closed', ['Closed', 'Open'])).toEqual(['Open'])
    // Excel writes "not blank" as not equal to a space
    expect(shown(' ', ['a', 0, '', null])).toEqual(['a', 0])

    const band = customFilters({
      and: true,
      filters: [
        { operator: 'greaterThanOrEqual', value: '10' },
        { operator: 'lessThanOrEqual', value: '20' },
      ],
    })
    expect([9, 10, 15, 20, 21].map((cell) => customFiltersMatch(band, cell))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ])
    const outside = customFilters({
      filters: [
        { operator: 'lessThan', value: '10' },
        { operator: 'greaterThan', value: '20' },
      ],
    })
    expect([5, 15, 25].map((cell) => customFiltersMatch(outside, cell))).toEqual([
      true,
      false,
      true,
    ])
    const truth = customFilters({ filters: [{ operator: 'equal', value: 'TRUE' }] })
    expect([true, false].map((cell) => customFiltersMatch(truth, cell))).toEqual([true, false])
    // "1e2" is not a number to the editor's filter, so no row meets the comparison
    const exponent = customFilters({ filters: [{ operator: 'greaterThan', value: '1e2' }] })
    expect(customFiltersMatch(exponent, 150)).toBe(false)
    const textBound = customFilters({ filters: [{ operator: 'lessThan', value: 'm' }] })
    expect(customFiltersMatch(textBound, 1)).toBe(false)
    expect(['Apple', 'M', 'pear', ''].map((cell) => customFiltersMatch(textBound, cell))).toEqual([
      true,
      false,
      false,
      false,
    ])
  })
})
