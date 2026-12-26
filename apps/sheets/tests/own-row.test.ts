// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A formula the file has for one cell takes of a column the cell in its own row
// (docs/spec/editors/spreadsheet.md, Own row). The answers were worked out by hand.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

/** In row 2, where Price is 400: the formula, its result, and its result with 3 for Qty. */
const ROW_2: Record<string, [formula: string, value: number | string, after: number | string]> = {
  O2: ['Price*Qty', 800, 1200],
  P2: ['Price', 400, 400],
  Q2: ['IF(Price&gt;250,Qty,"")', 2, 3],
  R2: ['ROUND(Price/SUM(Price),1)', 0.4, 0.4],
  S2: ['SUM(Price)*3/Qty', 1500, 1000],
  T2: ['Items[Cost]*N2:N4', 10, 15],
  U2: ['-B2:B5', -400, -400],
  V2: ['VLOOKUP(Price,B2:N5,13,FALSE)', 2, 3],
}

function book(): Uint8Array {
  const cells = Object.entries(ROW_2).map(([a1, [f, v]]) => [a1, { f, v }])
  const parts = unzipSync(
    trickyBook({
      ...Object.fromEntries(cells),
      N2: 2,
      N3: 2,
      N4: 2,
      N5: 2,
      // in another row, below the column, and without a value, as we save it
      O4: { f: 'Price*Qty', v: 600 },
      O5: { f: 'Price*Qty' },
      O7: { f: 'Price*Qty', v: '#VALUE!' },
      // over a row
      B8: { f: 'B2:D2*2', v: 800 },
      // an array has all its results
      R8: { f: 'Price*Qty', ref: 'R8:R11' },
    } as never),
  )
  const names = Object.entries({ Price: 'Ledger!$B$2:$B$5', Qty: 'Ledger!$N$2:$N$5' }).map(
    ([name, f]) => `<definedName name="${name}">${f}</definedName>`,
  )
  parts['xl/workbook.xml'] = strToU8(
    strFromU8(parts['xl/workbook.xml']!).replace(
      '</definedNames>',
      `${names.join('')}</definedNames>`,
    ),
  )
  return zipSync(parts)
}

describe('a formula the file has for one cell', () => {
  it('takes of a range the cell in its own row or column, an array all of them', async () => {
    const b = await liveWorkbook(book())
    const value = (a1: string, of = b) => of.sheet('Ledger').getRange(a1).getValue()
    const ledger = b.sheet('Ledger')
    ledger.getRange('N2').setValue(3)
    await b.settle()
    for (const [a1, [formula, , after]] of Object.entries(ROW_2))
      expect(value(a1), formula).toBe(after)
    const others = ['O4', 'O5', 'O7', 'B8', 'R8', 'R9', 'R11']
    const theirs = [600, 400, '#VALUE!', 800, 1200, 200, 400]
    expect(others.map((a1) => value(a1))).toEqual(theirs)

    // typed here it is what the grid makes of it
    ledger.getRange('X8').setValue({ f: '=Price*2' })
    await b.settle()
    expect(['X8', 'X9'].map((a1) => value(a1))).toEqual([800, 200])

    // goes on in its row below a new one
    await perform(b, { kind: 'insert', axis: 'row', sheet: 'Ledger', at: 1, count: 1 })
    ledger.getRange('N3').setValue(4)
    await b.settle()
    expect(['O3', 'O5', 'O6'].map((a1) => value(a1))).toEqual([1600, 600, 400])

    const again = await liveWorkbook(await b.save(), 'again.xlsx')
    expect(['O3', 'O5', 'O6', 'O8', 'S3'].map((a1) => value(a1, again))).toEqual([
      1600,
      600,
      400,
      '#VALUE!',
      750,
    ])
  }, 120_000)

  it('is held where the ranges cover different rows, or a function takes them in its own way', async () => {
    const held = [
      'B2:B5*C:C',
      'B2:B5*B3:B6',
      'B2:B5*{1;2;3;4}',
      'SKEW.P(B2:B5*2)',
      'MULTINOMIAL(B2:B5/100)',
      'HYPERLINK("x",B2:B5)',
      'MATCH(A2:A5,A5:A8,0)',
      'ROW(A2:A5)',
      'VLOOKUP("c",A2:C5,C2:C5,FALSE)',
      'OFFSET(B2,C2:C5,0)',
      'SUM(INDIRECT("Items[Cost]"))',
    ]
    // where Excel has 2500 the engine would have 7500; B3 is 100
    const computed = { 'ROUND(B2:B5, 0)': 100, '(B2:B5&"x")': '100x', 'SUM(B2:B5)*2': 2200 }
    const at = (n: number) => `${String.fromCharCode(75 + n)}3`
    const formulas = [...held, ...Object.keys(computed)]
    const cells = formulas.map((f, n) => [at(n), { f: f.replace('&', '&amp;'), v: 'FILE' }])
    const b = await liveWorkbook(
      trickyBook({ ...Object.fromEntries(cells), Z3: { f: 'B2:B5*C:C' } } as never),
    )
    b.sheet('Ledger').getRange('B2').setValue(500)
    await b.settle()
    const values = formulas.map((_, n) => b.sheet('Ledger').getRange(at(n)).getValue())
    expect(values).toEqual([...held.map(() => 'FILE'), ...Object.values(computed)])
    expect(b.sheet('Ledger').getRange('Z3').getValue()).toBe('#VALUE!')
  }, 60_000)
})

it('SUM counts the whole range chosen by IF or CHOOSE with one selector cell', async () => {
  const b = await liveWorkbook(
    trickyBook({
      M1: 1,
      N1: { f: 'SUM(IF(M1,B2:B5,C2:C5))', v: 1000 },
      N2: { f: 'SUM(CHOOSE(M1,B2:B5,C2:C5))', v: 1000 },
    }),
  )
  const sheet = b.sheet('Ledger')
  sheet.getRange('B2').setValue(500)
  await b.settle()
  expect(sheet.getRange('N1:N2').getValues()).toEqual([[1100], [1100]])
  sheet.getRange('M1').setValue(2)
  await b.settle()
  expect(sheet.getRange('N2').getValue()).toBe(275)
  sheet.getRange('M1').setValue(0)
  await b.settle()
  expect(sheet.getRange('N1').getValue()).toBe(275)
})

it('INDIRECT follows local addresses and holds table references', async () => {
  const b = await liveWorkbook(
    trickyBook({
      M1: 'Stock!B2:B4',
      M2: 'Items[Cost]',
      N1: { f: 'INDIRECT("Stock!$B$2")', v: 5 },
      N2: { f: 'SUM(INDIRECT(M1))', v: 15 },
      N3: { f: 'IFERROR(SUM(INDIRECT(M2)),0)', v: 15 },
      N4: { f: 'N2+1', v: 16 },
      N5: { f: 'IFERROR(INDIRECT(M2),0)' },
    }),
  )
  const sheet = b.sheet('Ledger')
  b.sheet('Stock').getRange('B2').setValue(10)
  await b.settle()
  expect(sheet.getRange('N1:N3').getValues()).toEqual([[10], [20], [15]])
  sheet.getRange('M1').setValue('B2:B5')
  await b.settle()
  expect(sheet.getRange('N2').getValue()).toBe(1000)
  sheet.getRange('M1').setValue('Items[Cost]')
  await b.settle()
  expect(sheet.getRange('N2:N5').getValues()).toEqual([[15], [15], [16], [0]])
})
