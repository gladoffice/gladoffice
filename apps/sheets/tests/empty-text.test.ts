// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The result "" of a formula is a text, and only a cell without a content equals 0 as well as ""
// (docs/spec/editors/spreadsheet.md, Empty texts). The answers are Excel's, by its rules: a text
// is more than any number, and arithmetic with "" is #VALUE!.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { calculateNow } from '../src/renderer/calc-options'
import { enterCell, text } from './helpers/enter-cell'
import { buildEditFixture } from './fixture-builder'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

type Value = number | string
/** `@` is the cell: with a formula's "", and with nothing in it. */
const FORMULAS: [formula: string, text: Value, empty: Value][] = [
  ['IF(@=0,"yes","no")', 'no', 'yes'],
  ['IF(0=@,"yes","no")', 'no', 'yes'],
  ['IF(@&lt;&gt;0,"yes","no")', 'yes', 'no'],
  ['IF(0&lt;&gt;@,"yes","no")', 'yes', 'no'],
  ['IF(@&lt;0,"yes","no")', 'no', 'no'],
  ['IF(0&lt;@,"yes","no")', 'yes', 'no'],
  ['IF(@&gt;0,"yes","no")', 'yes', 'no'],
  ['IF(@=N2,"yes","no")', 'yes', 'yes'],
  ['IF(N2=@,"yes","no")', 'yes', 'yes'],
  ['IF(@&lt;&gt;N2,"yes","no")', 'no', 'no'],
  ['IF(A2&gt;@,"yes","no")', 'yes', 'yes'],
  ['SUMPRODUCT((@:@=N2:N2)*1)', 1, 1],
  ['IF(@="","yes","no")', 'yes', 'yes'],
  ['IF(""=@,"yes","no")', 'yes', 'yes'],
  ['IF(@&lt;&gt;"","yes","no")', 'no', 'no'],
  ['IF(@&gt;"","yes","no")', 'no', 'no'],
  ['IF(@&lt;"","yes","no")', 'no', 'no'],
  ['SUM(@,5)', 5, 5],
  ['SUM(@:@)', 0, 0],
  ['COUNTIF(@:@,0)', 0, 0],
  ['COUNTIF(@:@,"")', 1, 1],
  ['COUNTIF(@:@,"&lt;&gt;")', 1, 0],
  ['COUNTIFS(@:@,"&lt;&gt;",A2:A2,"c")', 1, 0],
  ['SUMIF(@:@,"&lt;&gt;",B5:B5)', 200, 0],
  ['COUNTIF(@:@,"*")', 1, 0],
  ['COUNTIF(@:@,"&lt;&gt;*")', 0, 1],
  ['COUNTIF(@:@,"?*")', 0, 0],
  ['COUNTIF(@:@,"&lt;&gt;x")', 1, 1],
  ['COUNTIF(@:@,"&lt;&gt;0")', 1, 1],
  ['COUNTIF(@:@,"=")', 0, 1],
  ['SUMIF(@:@,"=",B5:B5)', 0, 200],
  ['COUNTIF(@:@,"="&amp;N2)', 0, 1],
  ['COUNTIFS(@:@,M4)', 0, 1],
  ['SUMIFS(B5:B5,@:@,M4)', 0, 200],
  // N2 is empty
  ['IFERROR(VLOOKUP(N2,@:@,1,FALSE),"none")', 'none', 'none'],
  ['IFERROR(HLOOKUP(N2,@:@,1,FALSE),"none")', 'none', 'none'],
  ['IFERROR(VLOOKUP(0,@:@,1,FALSE),"none")', 'none', 'none'],
  ['VLOOKUP("c",A2:@,13,FALSE)&amp;"x"', 'x', 'x'],
  ['COUNTBLANK(@:@)', 1, 1],
  ['COUNTA(@:@)', 1, 0],
  ['COUNT(@:@)', 0, 0],
  ['IF(ISBLANK(@),"yes","no")', 'no', 'yes'],
  ['@&amp;"x"', 'x', 'x'],
  ['@+1', '#VALUE!', 1],
  ['IF(@,1,2)', '#VALUE!', 2],
  ['IF(@&amp;"true",1,2)', 1, 1],
  ['IF(@&amp;"x",1,2)', '#VALUE!', '#VALUE!'],
  ['IF(@&amp;"false",1,2)', 2, 2],
]

it('the result "" of a formula is a text, and an empty cell equals 0 and ""', async () => {
  const cells = FORMULAS.flatMap(([f, text, empty], n) => [
    // twice: the second comparison of a column can come from Univer's cache
    ...['O', 'P'].map((column) => [`${column}${n + 11}`, { f: f.replaceAll('@', 'M3'), v: text }]),
    ...['Q', 'R'].map((column) => [`${column}${n + 11}`, { f: f.replaceAll('@', 'N3'), v: empty }]),
  ])
  const b = await liveWorkbook(
    trickyBook({ M3: { f: 'IF(B2&gt;0,"","x")', v: '' }, M4: '=', ...Object.fromEntries(cells) }),
  )
  const sheet = b.sheet('Ledger')
  const now = () =>
    FORMULAS.map(([f], n) => [f, ...sheet.getRange(`O${n + 11}:R${n + 11}`).getValues()[0]!])
  const typeIn = async (text: string) => {
    await perform(b, { kind: 'type', sheet: 'Ledger', row: 2, column: 13, text })
    await b.settle()
  }
  const right = FORMULAS.map(([f, text, empty]) => [f, text, text, empty, empty])
  expect(now()).toEqual(right)
  // a new result "", then one that stays while N2 changes
  sheet.getRange('B2').setValue(-1)
  await b.settle()
  expect(sheet.getRange('O11').getValue()).toBe('no')
  expect(sheet.getRange('O19').getValue()).toBe('no')
  sheet.getRange('B2').setValue(5)
  await b.settle()
  expect(now()).toEqual(right)
  // a cell that was emptied is an empty one: by Delete, and by writing ""
  for (const empty of [() => sheet.getRange('N3').clearContent(), () => typeIn('')]) {
    await typeIn('3')
    expect(sheet.getRange('Q11').getValue()).toBe('no')
    await empty()
    await b.settle()
    expect(now()).toEqual(right)
  }
}, 60_000)

it('a held formula with the value "" is a text for the others', async () => {
  const b = await liveWorkbook(
    trickyBook({
      M3: { f: '_xlfn.NOTINUNIVER(B2)', v: '' },
      O3: { f: 'IF(M3=0,"yes","no")', v: 'no' },
      O4: { f: 'IF(M3="","yes","no")', v: 'yes' },
    }),
  )
  const sheet = b.sheet('Ledger')
  const now = () => ['O3', 'O4'].map((a1) => sheet.getRange(a1).getValue())
  expect(now()).toEqual(['no', 'yes'])
  calculateNow(b.runtime)
  await b.settle()
  expect(now()).toEqual(['no', 'yes'])
}, 60_000)

it('a shared empty string counts until the cell is emptied', async () => {
  const parts = unzipSync(await buildEditFixture())
  const strings = 'xl/sharedStrings.xml'
  parts[strings] = strToU8(strFromU8(parts[strings]!).replace('Hello', ''))
  const b = await liveWorkbook(zipSync(parts))
  const sheet = b.sheet('Data')
  sheet.getRange('D1').setFormula('=COUNTA(A1)')
  sheet.getRange('D2').setFormula('=IF(A1=0,"yes","no")')
  await b.settle()
  const results = sheet.getRange('D1:D2')
  expect(results.getValues()).toEqual([[1], ['no']])
  await enterCell({ runtime: b.runtime, sheet }, { type: text('written') })
  await enterCell({ runtime: b.runtime, sheet }, { type: text('') })
  await b.settle()
  expect(results.getValues()).toEqual([[0], ['yes']])
  const again = await liveWorkbook(await b.save(), 'again.xlsx')
  expect(again.sheet('Data').getRange('D1:D2').getValues()).toEqual([[0], ['yes']])
})
