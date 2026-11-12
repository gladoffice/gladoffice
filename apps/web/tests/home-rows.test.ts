// SPDX-License-Identifier: Apache-2.0
// Balanced create rows (docs/spec/shell.md, Home).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import {
  balancedColumns,
  balancedRows,
  cardMinimum,
  maxColumns,
  roomColumns,
} from '../src/home-rows'

it('balanced rows differ by at most one card for every count', () => {
  for (let n = 1; n <= 40; n++) {
    for (let m = 1; m <= n + 2; m++) {
      const rows = balancedRows(n, m)
      const k = Math.min(m, maxColumns)
      expect(rows.reduce((sum, count) => sum + count, 0)).toBe(n)
      expect(rows[0]).toBeLessThanOrEqual(k)
      expect(rows[0]).toBe(balancedColumns(n, m))
      // fuller rows first, at most one card apart
      for (const count of rows) expect(rows[0]! - count).toBeLessThanOrEqual(1)
      expect([...rows].sort((a, b) => b - a)).toEqual(rows)
      // the fewest rows that do it
      if (rows.length > Math.ceil(n / k)) {
        const fewer = rows.length - 1
        const c = Math.ceil(n / fewer)
        expect(n - (fewer - 1) * c < c - 1 || c > k).toBe(true)
      }
    }
  }
})

it('the spec table for nine, eleven and fourteen cards', () => {
  const table = (n: number) => Array.from({ length: n }, (_, m) => balancedRows(n, m + 1))
  expect(table(9)).toEqual([
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [2, 2, 2, 2, 1],
    [3, 3, 3],
    [3, 3, 3],
    ...Array(5).fill([5, 4]),
  ])
  expect(table(11)).toEqual([
    Array(11).fill(1),
    [2, 2, 2, 2, 2, 1],
    [3, 3, 3, 2],
    [4, 4, 3],
    [4, 4, 3],
    ...Array(6).fill([6, 5]),
  ])
  expect(table(14).slice(1)).toEqual([
    [2, 2, 2, 2, 2, 2, 2],
    [3, 3, 3, 3, 2],
    [3, 3, 3, 3, 2],
    [5, 5, 4],
    [5, 5, 4],
    ...Array(8).fill([7, 7]),
  ])
  // up to seven cards make one row when there is room
  expect(balancedRows(7, 7)).toEqual([7])
  expect(balancedRows(7, 5)).toEqual([4, 3])
})

it('eleven cards make 6 + 5 on a 1366 px laptop window (owner, 2026-11-12)', () => {
  // the largest card minimum that still fits six columns in a 1258 px create section
  expect(cardMinimum).toBe(199)
  const room = (container: number) => Math.floor((container + 12) / (cardMinimum + 12))
  // window width minus the two 54 px gutters
  expect(balancedRows(11, room(1366 - 108))).toEqual([6, 5])
  expect(balancedRows(11, room(1362 - 108))).toEqual([6, 5])
  expect(balancedRows(11, room(1361 - 108))).toEqual([4, 4, 3])
  expect(balancedRows(11, room(1440 - 108))).toEqual([6, 5])
})

it('Home sets the column count for every room as custom properties', () => {
  expect(roomColumns(11)).toBe(
    '--columns-1: 1; --columns-2: 2; --columns-3: 3; --columns-4: 4; --columns-5: 4; ' +
      '--columns-6: 6; --columns-7: 6',
  )
})

it('the stylesheet picks the columns for every room up to seven and no wider', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8')
  const query = (m: number) => `@container create (min-width: ${m * cardMinimum + (m - 1) * 12}px)`
  for (let m = 2; m <= maxColumns; m++) {
    const start = css.indexOf(query(m))
    expect(start, query(m)).toBeGreaterThan(0)
    expect(css.slice(start, css.indexOf('}', start))).toContain(`--columns: var(--columns-${m});`)
  }
  expect(css).not.toContain(query(maxColumns + 1))
})
