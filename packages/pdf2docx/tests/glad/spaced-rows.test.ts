// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { clusterCombiningMarks, groupIntoLines } from '../../src/analyze/lines'
import { detectStreamTables } from '../../src/analyze/stream'
import { splitIntoUnits } from '../../src/analyze/units'
import { mkText } from '../helpers/chars'

type Row = [y: number, ...pieces: [text: string, x: number][]]

const tablesOf = (rows: Row[]) => {
  const chars = rows.flatMap(([y, ...pieces]) =>
    pieces.flatMap(([text, x]) => mkText(text, x, { y }).chars),
  )
  const units = splitIntoUnits(groupIntoLines(clusterCombiningMarks(chars)))
  return detectStreamTables(units, { strokes: [], fills: [], ignoredPaths: 0 }).tables
}

const prices: [string, string, string][] = [
  ['Bolt', '12', '3.50'],
  ['Washer', '100', '0.20'],
  ['Hinge', '4', '11.00'],
  ['Bracket', '25', '7.40'],
]

// 10 pt text every 34 pt: the gap is 2.6 times the row's height
const spaced = (pitch: (row: number) => number): Row[] =>
  prices.map(([item, count, price], i) => [
    pitch(i),
    [item, 100],
    [count, 250],
    [price, 400 - price.length * 5],
  ])

it('rows far apart with the same columns and an even pitch are one table', () => {
  const tables = tablesOf(spaced((i) => 700 - 34 * i))
  expect(tables).toHaveLength(1)
  expect(tables[0]!.rows).toHaveLength(4)
  expect(tables[0]!.colWidthsPt).toHaveLength(3)
})

it('rows far apart stay text when the pitch is uneven or the columns do not line up', () => {
  expect(tablesOf(spaced((i) => 700 - [0, 27, 64, 91][i]!))).toHaveLength(0)
  const drifting = spaced((i) => 700 - 34 * i).map(([y, a, [count, x], c], i): Row => [
    y,
    a,
    [count, x + 14 * i],
    c,
  ])
  expect(tablesOf(drifting)).toHaveLength(0)
})

it('a short contents list with its pages stays text', () => {
  const entries = ['I', 'II', 'III'].map((n, i): Row => [
    700 - 34 * i,
    [n, 80],
    [`Chapter ${n}`, 115],
    [String(3 + 9 * i), 480],
  ])
  expect(tablesOf(entries)).toHaveLength(0)
})

it('two pieces a row, or two such rows, are not enough', () => {
  const rows = spaced((i) => 700 - 34 * i)
  expect(tablesOf(rows.map(([y, a, b]): Row => [y, a!, b!]))).toHaveLength(0)
  expect(tablesOf(rows.slice(0, 2))).toHaveLength(0)
})
