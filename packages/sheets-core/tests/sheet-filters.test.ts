// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, The filters of a sheet and its tables.
import { expect, it } from 'vitest'
import { criterionTest, fileCriteria, filterFor } from '../src/sheet-filters'

const area = (startColumn: number, endColumn: number) => ({
  startRow: 0,
  endRow: 9,
  startColumn,
  endColumn,
})
const own = { range: area(6, 7) }
const one = { table: 'One', range: area(0, 1) }
const two = { table: 'Two', range: area(1, 2) }

it('an op means the named table, else the own filter, else the only one that fits', () => {
  expect(filterFor([one, own, two], {})).toBe(own)
  expect(filterFor([one, own, two], { tableName: 'two' })).toBe(two)
  expect(filterFor([one, own, two], { column: 'A' })).toBe(one)
  expect(() => filterFor([one, two], { column: 'B' })).toThrow('give tableName: "One", "Two"')
  expect(() => filterFor([one], { column: 'F' })).toThrow('column F is outside the filter range')
  expect(() => filterFor([one], { tableName: 'X' })).toThrow('there is "One"')
  expect(() => filterFor([], {})).toThrow('run setFilter first')
})

it('a criterion without a form of its own keeps its XML, and one nobody knows hides nothing', () => {
  const colour = '<colorFilter dxfId="0"/>'
  const month = '<filters><dateGroupItem year="2026" month="5" dateTimeGrouping="month"/></filters>'
  // as the engine gives it: without the opening tag
  const xml =
    `<filterColumn colId="0"><filters><filter val="a"/></filters></filterColumn>` +
    `<filterColumn colId="1">${colour}</filterColumn><filterColumn colId="2">${month}</filterColumn></autoFilter>`
  expect(fileCriteria(xml)).toEqual([
    { colId: 1, file: colour },
    { colId: 2, file: month },
  ])
  expect(['x', 1, null].map(criterionTest(colour, false))).toEqual([true, true, true])
  const atLeast5 =
    '<customFilters><customFilter operator="greaterThanOrEqual" val="5"/></customFilters>'
  expect([5, 4].map(criterionTest(atLeast5, false))).toEqual([true, false])
  // 1 and 31 May 2026, 1 June 2026
  expect([46143, 46173, 46174].map(criterionTest(month, false))).toEqual([true, true, false])
})
