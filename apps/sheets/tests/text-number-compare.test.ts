// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A text that looks like a number is no number for =, < and MATCH, however often its column is
// compared in one calculation, and is one for COUNTIF (docs/spec/editors/spreadsheet.md, Numbers in
// Text cells).
import { afterEach, expect, it } from 'vitest'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

/** M3 has the text 100, M4 the number 100 and M5 the text 9. */
const FORMULAS: [formula: string, excel: number | string][] = [
  ['IF(M3=100,"equal","not")', 'not'],
  ['IF(M4="100","equal","not")', 'not'],
  ['IF(M4=100,"equal","not")', 'equal'],
  ['IF(M3="100","equal","not")', 'equal'],
  ['IF(M3&lt;&gt;100,"other","same")', 'other'],
  ['IF(M3&lt;150,"less","more")', 'more'],
  ['IF(M5&lt;"10","less","more")', 'more'],
  ['SUMPRODUCT((M3:M4=100)*1)', 1],
  ['COUNTIF(M3:M4,100)', 2],
  ['MATCH(100,M3:M4,0)', 2],
  ['MATCH("100",M3:M4,0)', 1],
]

it('a text that looks like a number equals no number, at the third comparison as at the first', async () => {
  const cells = FORMULAS.flatMap(([f, v], n) =>
    ['O', 'P', 'Q'].map((column) => [`${column}${n + 11}`, { f, v }] as const),
  )
  const b = await liveWorkbook(
    trickyBook({ M3: '100', M4: 100, M5: '9', ...Object.fromEntries(cells) }),
  )
  const sheet = b.sheet('Ledger')
  const now = () =>
    FORMULAS.map(([f], n) => [f, ...sheet.getRange(`O${n + 11}:Q${n + 11}`).getValues()[0]!])
  const right = FORMULAS.map(([f, excel]) => [f, excel, excel, excel])
  expect(now()).toEqual(right)
  sheet.getRange('M3').setValue({ v: 'x', t: 1 })
  sheet.getRange('M4').setValue(7)
  await b.settle()
  expect(now()).not.toEqual(right)
  sheet.getRange('M3').setValue({ v: '100', t: 1 })
  sheet.getRange('M4').setValue(100)
  await b.settle()
  expect(now()).toEqual(right)
}, 60_000)
