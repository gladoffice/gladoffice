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
  rowStarts,
  cardStart,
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
      // the fewest rows that fit
      if (rows.length > 1) expect(Math.ceil(n / (rows.length - 1))).toBeGreaterThan(k)
    }
  }
})

it('the spec table for nine, eleven, thirteen and fourteen cards', () => {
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
  expect(table(13).slice(2)).toEqual([
    [3, 3, 3, 2, 2],
    [4, 3, 3, 3],
    [5, 4, 4],
    [5, 4, 4],
    ...Array(7).fill([7, 6]),
  ])
  expect(table(14).slice(1)).toEqual([
    [2, 2, 2, 2, 2, 2, 2],
    [3, 3, 3, 3, 2],
    [4, 4, 3, 3],
    [5, 5, 4],
    [5, 5, 4],
    ...Array(8).fill([7, 7]),
  ])
  // up to seven cards make one row when there is room
  expect(balancedRows(7, 7)).toEqual([7])
  expect(balancedRows(7, 5)).toEqual([4, 3])
})

it('every count from eight to eighteen takes ceil(n / r) columns for the fewest rows r that fit', () => {
  // [cards, room, columns]: never two columns where three or more fit
  const table: [number, number, number][] = [
    [8, 3, 3],
    [8, 4, 4],
    [8, 7, 4],
    [9, 4, 3],
    [9, 5, 5],
    [10, 3, 3],
    [10, 4, 4],
    [10, 5, 5],
    [11, 3, 3],
    [11, 4, 4],
    [11, 5, 4],
    [11, 6, 6],
    [12, 4, 4],
    [12, 5, 4],
    [12, 6, 6],
    [13, 4, 4],
    [13, 5, 5],
    [13, 6, 5],
    [13, 7, 7],
    [14, 4, 4],
    [14, 6, 5],
    [14, 7, 7],
    [15, 4, 4],
    [15, 6, 5],
    [15, 7, 5],
    [16, 4, 4],
    [16, 5, 4],
    [16, 6, 6],
    [16, 7, 6],
    [17, 5, 5],
    [17, 6, 6],
    [17, 7, 6],
    [18, 5, 5],
    [18, 6, 6],
    [18, 7, 6],
  ]
  for (const [n, m, columns] of table) expect(balancedColumns(n, m), `${n} in ${m}`).toBe(columns)
  for (let n = 8; n <= 18; n++)
    for (let m = 1; m <= 12; m++) {
      const k = Math.min(m, maxColumns)
      const rows = Math.max(2, Math.ceil(n / k))
      let r = rows
      while (Math.ceil(n / r) > k) r++
      expect(balancedColumns(n, m), `${n} in ${m}`).toBe(Math.ceil(n / r))
      if (m >= 3) expect(balancedColumns(n, m), `${n} in ${m}`).toBeGreaterThanOrEqual(3)
    }
  expect(balancedRows(13, 6)).toEqual([5, 4, 4])
  expect(balancedRows(13, 7)).toEqual([7, 6])
  expect(balancedRows(13, 4)).toEqual([4, 3, 3, 3])
  expect(balancedRows(13, 1)).toEqual(Array(13).fill(1))
})

it('every shorter row after the first starts at the first column', () => {
  // 13 in five columns: 5 + 4 + 4, the third row starts at card 9
  expect(rowStarts(13, 6)).toEqual([9])
  expect(rowStarts(13, 4)).toEqual([7, 10])
  expect(rowStarts(13, 7)).toEqual([])
  expect(rowStarts(11, 5)).toEqual([])
  expect(rowStarts(13, 1)).toEqual([])
  for (let n = 1; n <= 30; n++)
    for (let m = 1; m <= 9; m++) {
      const rows = balancedRows(n, m)
      const starts = rows.slice(0, -1).map((_, i) => rows.slice(0, i + 1).reduce((a, b) => a + b))
      // the grid wraps by itself after a full row; only a row after a shorter one is forced
      expect(rowStarts(n, m)).toEqual(starts.filter((_, i) => rows[i]! < rows[0]!))
    }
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
  expect(roomColumns(13)).toBe(
    '--columns-1: 1; --columns-2: 2; --columns-3: 3; --columns-4: 4; --columns-5: 5; ' +
      '--columns-6: 5; --columns-7: 7',
  )
  // the card that starts a shorter row, per room
  expect(cardStart(13, 9)).toBe('--start-5: 1; --start-6: 1')
  expect(cardStart(13, 10)).toBe('--start-4: 1')
  expect(cardStart(13, 0)).toBe('')
})

it('the stylesheet picks the columns for every room up to seven and no wider', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8')
  const query = (m: number) => `@container create (min-width: ${m * cardMinimum + (m - 1) * 12}px)`
  for (let m = 2; m <= maxColumns; m++) {
    const start = css.indexOf(query(m))
    expect(start, query(m)).toBeGreaterThan(0)
    const block = css.slice(start, css.indexOf('\n}', start))
    expect(block).toContain(`--columns: var(--columns-${m});`)
    expect(block).toContain(`grid-column-start: var(--start-${m}, auto);`)
  }
  expect(css).not.toContain(query(maxColumns + 1))
})
