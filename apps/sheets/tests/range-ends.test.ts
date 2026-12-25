// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Ranges whose end is computed (docs/spec/editors/spreadsheet.md, Held values). B2 to B5 of the
// ledger are 400, 100, 300 and 200; the answers were worked out by hand.
import { afterEach, expect, it } from 'vitest'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

const FORMULAS: [formula: string, k1Is4: number, k1Is3: number][] = [
  ['SUM(B2:INDEX(B:B,K1))', 800, 500],
  ['SUM(B2:INDEX(B:B,K2))', 1000, 800],
  ['SUM(INDEX(B:B,K1):B5)', 500, 600],
  ['SUM(B2:OFFSET(B2,K1-2,0))', 800, 500],
  ['SUM(Ledger!B2:INDEX(Ledger!B:B,K1))', 800, 500],
]

it('a range that ends at INDEX or OFFSET follows what they read, typed and from a file', async () => {
  const own = Object.fromEntries(FORMULAS.map(([f, v], n) => [`O${n + 11}`, { f, v }]))
  const b = await liveWorkbook(trickyBook({ ...own, K1: 4, K2: { f: 'K1+1', v: 5 } }))
  const sheet = b.sheet('Ledger')
  for (const [n, [f]] of FORMULAS.entries())
    await perform(b, { kind: 'type', sheet: 'Ledger', row: n + 10, column: 15, text: `=${f}` })
  await perform(b, {
    kind: 'type',
    sheet: 'Ledger',
    row: 19,
    column: 15,
    text: '=SUM(B2:INDEX(B:B,0))',
  })
  await b.settle()
  const now = () =>
    FORMULAS.map(([f], n) => [f, ...sheet.getRange(`O${n + 11}:P${n + 11}`).getValues()[0]!])
  expect(now()).toEqual(FORMULAS.map(([f, v]) => [f, v, v]))
  sheet.getRange('K1').setValue(3)
  await b.settle()
  expect(now()).toEqual(FORMULAS.map(([f, , v]) => [f, v, v]))
  // the whole column, which the engine cannot join to a cell
  expect(sheet.getRange('P20').getValue()).toBe('#VALUE!')
}, 120_000)
