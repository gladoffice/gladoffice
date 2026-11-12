// SPDX-License-Identifier: Apache-2.0
// Balanced create rows (docs/spec/shell.md, Home).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { balancedColumns, balancedRows, maxRoom, roomColumns } from '../src/home-rows'

it('balanced rows differ by at most one card for every count', () => {
  for (let n = 1; n <= 40; n++) {
    for (let m = 1; m <= n + 2; m++) {
      const rows = balancedRows(n, m)
      expect(rows.reduce((sum, count) => sum + count, 0)).toBe(n)
      expect(rows[0]).toBeLessThanOrEqual(m)
      expect(rows[0]).toBe(balancedColumns(n, m))
      // fuller rows first, at most one card apart
      for (const count of rows) expect(rows[0]! - count).toBeLessThanOrEqual(1)
      expect([...rows].sort((a, b) => b - a)).toEqual(rows)
      // the fewest rows that do it
      if (rows.length > Math.ceil(n / m)) {
        const fewer = rows.length - 1
        const c = Math.ceil(n / fewer)
        expect(n - (fewer - 1) * c < c - 1 || c > m).toBe(true)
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
    [5, 4],
    [5, 4],
    [5, 4],
    [5, 4],
    [9],
  ])
  expect(table(11).slice(1)).toEqual([
    [2, 2, 2, 2, 2, 1],
    [3, 3, 3, 2],
    [4, 4, 3],
    [4, 4, 3],
    [6, 5],
    [6, 5],
    [6, 5],
    [6, 5],
    [6, 5],
    [11],
  ])
  expect(table(14).slice(1)).toEqual([
    [2, 2, 2, 2, 2, 2, 2],
    [3, 3, 3, 3, 2],
    [3, 3, 3, 3, 2],
    [5, 5, 4],
    [5, 5, 4],
    ...Array(7).fill([7, 7]),
    [14],
  ])
})

it('Home sets the column count for every room as custom properties', () => {
  expect(roomColumns(14)).toBe(
    '--columns-1: 1; --columns-2: 2; --columns-3: 3; --columns-4: 3; --columns-5: 5; ' +
      '--columns-6: 5; --columns-7: 7; --columns-8: 7; --columns-9: 7; --columns-10: 7; ' +
      '--columns-11: 7; --columns-12: 7; --columns-13: 7; --columns-14: 14',
  )
})

it('the stylesheet picks the columns for every room up to maxRoom', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8')
  for (let m = 2; m <= maxRoom; m++) {
    const query = `@container create (min-width: ${m * 212 + (m - 1) * 12}px)`
    const start = css.indexOf(query)
    expect(start, query).toBeGreaterThan(0)
    expect(css.slice(start, css.indexOf('}', start))).toContain(`--columns: var(--columns-${m});`)
  }
})
