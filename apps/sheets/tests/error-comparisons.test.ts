// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A cell that holds an error, compared by several formulas in one calculation
// (docs/spec/editors/spreadsheet.md, Errors in comparisons). The values are those of Excel.
import { afterEach, expect, it } from 'vitest'
import { calculateNow } from '../src/renderer/calc-options'
import { formatBook } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

const ERRORS: [formula: string, error: string][] = [
  ['="x"*1', '#VALUE!'],
  ['=1/0', '#DIV/0!'],
  ['=NA()', '#N/A'],
  ['=SQRT(-1)', '#NUM!'],
  ['=NOSUCHNAME', '#NAME?'],
  ['=#REF!', '#REF!'],
]

/** What each formula gives the first, second and third time it stands in the sheet. */
async function thrice(cells: Record<string, string | number>, formulas: string[]) {
  const live = await liveWorkbook(await formatBook({ A1: 1 }, ''))
  const sheet = live.sheet('Sheet1')
  for (const [at, value] of Object.entries(cells))
    sheet
      .getRange(at)
      .setValue(typeof value === 'string' && value[0] === '=' ? { f: value } : { v: value })
  const range = sheet.getRange(0, 20, formulas.length, 3)
  range.setValues(formulas.map((f) => [{ f }, { f }, { f }]))
  calculateNow(live.runtime)
  await live.settle(600)
  return range.getValues().map((row, n) => [formulas[n], ...row])
}

it('every formula that compares a cell with an error says the error, not only the first', async () => {
  const cells: Record<string, string | number> = { H1: 7 }
  const expected = ERRORS.flatMap(([formula, error], n) => {
    const at = `${'ABCDEF'[n]}1`
    cells[at] = formula
    return ['=', '<>', '<', '>', '<=', '>=', '&', '+']
      .flatMap((o) => [
        `=${at}${o}5`,
        `=5${o}${at}`,
        `=H1${o}${at}`,
        `=${at}${o}"a"`,
        `=${at}${o}J1`,
      ])
      .concat(`=${at}=${at}`, `=IF(${at}>5,"Review","OK")`)
      .map((f) => [f, error, error, error])
  })
  // of two errors the left one counts
  expected.push(['=A1>B1', '#VALUE!', '#VALUE!', '#VALUE!'])
  const formulas = expected.map(([f]) => f!)
  expect(await thrice(cells, formulas)).toEqual(expected)
}, 60_000)

it('a range with errors is compared and counted alike each time', async () => {
  const cells = { A1: '=NA()', A2: 7, A3: 7, A4: 'b', A5: '=1/0', A6: '=NA()', A7: 9 }
  const counts: [formula: string, excel: number | string][] = [
    ['=SUMPRODUCT((A1:A7>7)*1)', '#N/A'],
    ['=SUMPRODUCT(ISERROR(A1:A7="b")*1)', 3],
    ['=SUMPRODUCT(ISERROR(A1:A7<=7)*1)', 3],
    ['=SUMPRODUCT(--(A2:A4="b"))', 1],
    ['=COUNTIF(A1:A7,">=7")', 3],
    ['=COUNTIF(A1:A7,"b")', 1],
    ['=COUNTIF(A1:A7,"#N/A")', 2],
    ['=COUNTIF(A1:A7,"<>#N/A")', 5],
    ['=COUNTIF(A1:A7,"<>7")', 5],
  ]
  expect(
    await thrice(
      cells,
      counts.map(([f]) => f),
    ),
  ).toEqual(counts.map(([f, v]) => [f, v, v, v]))
}, 60_000)
