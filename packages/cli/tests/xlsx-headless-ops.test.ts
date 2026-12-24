// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Headless editor ops: textToColumns, subtotal and
// groupRows/groupCols run in `sheet apply` with the editor's rules.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, cells, part } from './xlsx-helpers'

const SHEET = 'xl/worksheets/sheet1.xml'

async function apply(file: string, ops: unknown[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['sheet', 'apply', file, '--ops', path, '--json'])
}

it('sheet apply runs subtotal as the editor does', async () => {
  const file = await book(tempDir(), [
    ['Region', 'Sales'],
    ['East', 1],
    ['East', 2],
    ['West', 4],
  ])
  const result = await apply(file, [
    {
      op: 'subtotal',
      sheet: 'table',
      range: 'A1:B4',
      groupBy: 'A',
      columns: ['B'],
      function: 'sum',
    },
  ])
  expect(result.code, result.stdout).toBe(0)
  const grid = await cells(file, SHEET)
  expect(grid.get('A4')?.value).toBe('East Total')
  expect(grid.get('B4')).toEqual({ formula: 'SUBTOTAL(9,$B$2:$B$3)', value: null })
  expect(grid.get('A5')?.value).toBe('West')
  expect(grid.get('A6')?.value).toBe('West Total')
  expect(grid.get('B6')).toEqual({ formula: 'SUBTOTAL(9,$B$5:$B$5)', value: null })
  expect(grid.get('A7')?.value).toBe('Grand Total')
  expect(grid.get('B7')).toEqual({ formula: 'SUBTOTAL(9,$B$2:$B$6)', value: null })
})

it('sheet apply splits text to columns', async () => {
  const file = await book(tempDir(), [['a,1,2.5'], ['plain'], ['d,,e']])
  const result = await apply(file, [
    { op: 'textToColumns', sheet: 'table', range: 'A1:A3', delimiter: 'comma' },
  ])
  expect(result.code, result.stdout).toBe(0)
  const grid = await cells(file, SHEET)
  expect([grid.get('A1')?.value, grid.get('B1')?.value, grid.get('C1')?.value]).toEqual([
    'a',
    1,
    2.5,
  ])
  expect(grid.get('A2')?.value).toBe('plain')
  expect(grid.get('B2')).toBeUndefined()
  expect([grid.get('A3')?.value, grid.get('C3')?.value]).toEqual(['d', 'e'])
})

it('sheet apply splits a long identifier whole', async () => {
  const id = '12345678901234567890'
  const file = await book(tempDir(), [[`Card,${id}`]])
  const result = await apply(file, [
    { op: 'textToColumns', sheet: 'table', range: 'A1:A1', delimiter: 'comma' },
  ])
  expect(result.code, result.stdout).toBe(0)
  expect((await cells(file, SHEET)).get('B1')?.value).toBe(id)
})

it('sheet apply groups, ungroups and collapses rows and columns', async () => {
  const file = await book(tempDir(), [
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9],
    [10, 11, 12],
    [13, 14, 15],
  ])
  const grouped = await apply(file, [
    { op: 'groupRows', sheet: 'table', row: 2, count: 3 },
    { op: 'groupRows', sheet: 'table', row: 3, count: 1 },
    { op: 'groupCols', sheet: 'table', column: 'B', count: 1 },
  ])
  expect(grouped.code, grouped.stdout).toBe(0)
  let xml = await part(file, SHEET)
  expect(xml).toMatch(/<row\b[^>]*\br="2"[^>]*outlineLevel="1"/)
  expect(xml).toMatch(/<row\b[^>]*\br="3"[^>]*outlineLevel="2"/)
  expect(xml).toMatch(/<col\b[^>]*min="2"[^>]*outlineLevel="1"/)

  // a later batch starts from the file's levels
  const collapsed = await apply(file, [
    { op: 'groupRows', sheet: 'table', row: 3, count: 1, action: 'ungroup' },
    { op: 'groupRows', sheet: 'table', row: 2, count: 3, action: 'hide_detail' },
  ])
  expect(collapsed.code, collapsed.stdout).toBe(0)
  xml = await part(file, SHEET)
  expect(xml).toMatch(/<row\b[^>]*\br="3"[^>]*outlineLevel="1"/)
  expect(xml).toMatch(/<row\b[^>]*\br="2"[^>]*hidden="1"/)
  expect(xml).toMatch(/<row\b[^>]*\br="5"[^>]*collapsed="1"/)

  const nothing = await apply(file, [
    { op: 'groupCols', sheet: 'table', column: 'C', count: 1, action: 'ungroup' },
  ])
  expect(nothing.code).not.toBe(0)
  expect(nothing.stdout + nothing.stderr).toMatch(/nothing in the span is grouped/)
})
