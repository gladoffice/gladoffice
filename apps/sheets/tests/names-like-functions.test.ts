// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A name may be spelled like a function or a sheet, as in Excel
// (docs/spec/editors/spreadsheet.md, Names spelled like a function).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { namesProtection } from '../src/renderer/app/names-protection'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

it('a formula cut to another sheet keeps its local name', async () => {
  const parts = unzipSync(
    trickyBook({ P1: { f: 'Year+YEAR(1)+TaxRate', v: 1902.25 }, P2: { f: 'Costs', v: 4 } }),
  )
  const path = 'xl/workbook.xml'
  parts[path] = strToU8(
    strFromU8(parts[path]!).replace(
      '</definedNames>',
      '<definedName name="Year" localSheetId="0">2</definedName><definedName name="Costs" localSheetId="0">4</definedName></definedNames>',
    ),
  )
  const b = await liveWorkbook(zipSync(parts))
  b.sheet('Ledger').getRange('P3').setFormula('=SUM(Costs)')
  b.sheet('Stock').getRange('P3').setFormula('=SUM(Costs)')
  await b.settle()
  expect(b.sheet('Ledger').getRange('P3').getValue()).toBe(4)
  expect(b.sheet('Stock').getRange('P3').getValue()).toBe(15)
  await perform(b, { kind: 'rename', sheet: 'Ledger', to: 'Last Year' })
  const box = { r0: 0, c0: 15, r1: 1, c1: 15 }
  await perform(b, { kind: 'move', sheet: 'Last Year', box, toSheet: 'Stock', row: 0, column: 15 })
  await b.settle()
  const formula = "'Last Year'!Year+YEAR(1)+TaxRate"
  expect(b.cell('Stock', 'P1')).toBe(`=${formula} → 1902.25`)
  const saved = strFromU8(unzipSync(await b.save())['xl/worksheets/sheet3.xml']!)
  expect(saved).toContain(`<f>${formula}</f>`)
  expect(saved).toContain("<f>'Last Year'!Costs</f>")
})

it('Name Manager takes a name spelled like a function or a sheet, and formulas tell the two apart', async () => {
  const b = await liveWorkbook(trickyBook())
  const { handleDefinedNameAction } = namesProtection({
    univerRef: { current: b.runtime },
    lazyWorkbookRef: { current: b.state() },
    setMessage: () => {},
    setPendingEdits: () => {},
  })
  const add = (name: string, ref = 'Rates!$A$1') =>
    handleDefinedNameAction({ kind: 'add', name, ref, sheetId: null })
  expect(['Rate', 'Stock', 'Year'].map((name) => add(name))).toEqual([null, null, null])
  // a cell address, a name that is there and one with a space stay refused
  for (const name of ['LOG10', 'rate', 'Rate it']) expect(add(name)).not.toBeNull()
  const formulas = { P1: '=Rate*4', P2: '=rate+YEAR(1)+Year', P3: '=ROUND(RATE(10,-100,800),4)' }
  for (const [at, text] of Object.values(formulas).entries())
    await perform(b, { kind: 'type', sheet: 'Ledger', row: at, column: 15, text })
  await perform(b, { kind: 'type', sheet: 'Ledger', row: 3, column: 15, text: '=Stock+Stock!B2' })
  await b.settle()
  const shown = (from: typeof b) =>
    ['P1', 'P2', 'P3', 'P4'].map((a1) => from.sheet('Ledger').getRange(a1).getValue())
  const right = [1, 1900.5, 0.0428, 5.25]
  expect(shown(b)).toEqual(right)
  const saved = await b.save()
  expect(strFromU8(unzipSync(saved)['xl/workbook.xml']!)).toContain(
    '<definedName name="Rate">Rates!$A$1</definedName>',
  )
  const again = await liveWorkbook(saved, 'again.xlsx')
  expect(shown(again)).toEqual(right)
  expect(again.cell('Ledger', 'P1')).toBe('=Rate*4 → 1')
}, 90_000)

it('a formula taken to another sheet keeps its original local names', async () => {
  const parts = unzipSync(
    trickyBook({ I1: { f: 'Year+YEAR(1)+TaxRate' } }, { Year: 'Ledger!$B$2' }),
  )
  const book = 'xl/workbook.xml'
  parts[book] = strToU8(
    strFromU8(parts[book]!).replace('name="Year"', 'name="Year" localSheetId="0"'),
  )
  const b = await liveWorkbook(zipSync(parts))
  await perform(b, { kind: 'type', sheet: 'Ledger', row: 1, column: 8, text: '=year+1' })
  const box = { r0: 0, c0: 8, r1: 1, c1: 8 }
  expect(
    await perform(b, { kind: 'move', sheet: 'Ledger', box, toSheet: 'Rates', row: 1, column: 1 }),
  ).toBe(true)
  const formulas = (live: typeof b) => live.sheet('Rates').getRange('B2:B3').getFormulas()
  const wanted = [['=Ledger!Year+YEAR(1)+TaxRate'], ['=Ledger!year+1']]
  expect(formulas(b)).toEqual(wanted)
  expect(formulas(await liveWorkbook(await b.save(), 'again.xlsx'))).toEqual(wanted)
}, 60_000)
