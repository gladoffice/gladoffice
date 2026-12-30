// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A name may be spelled like a function or a sheet, as in Excel
// (docs/spec/editors/spreadsheet.md, Names spelled like a function).
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { calculateNow } from '../src/renderer/calc-options'
import { namesProtection } from '../src/renderer/app/names-protection'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

function ledgerNames(bytes: Uint8Array, names: Record<string, string>) {
  const parts = unzipSync(bytes)
  const path = 'xl/workbook.xml'
  const local = Object.entries(names).map(
    ([name, text]) => `<definedName name="${name}" localSheetId="0">${text}</definedName>`,
  )
  parts[path] = strToU8(
    strFromU8(parts[path]!).replace('</definedNames>', local.join('') + '</definedNames>'),
  )
  return zipSync(parts)
}

it('nested and relative local names keep the file results', async () => {
  const file = trickyBook(
    { P1: { f: 'Fee', v: 20 }, P2: { f: 'AmountX', v: 100 } },
    { RateX: '3', Fee: '2', AmountX: '5' },
  )
  const b = await liveWorkbook(
    ledgerNames(file, { RateX: '10', Fee: 'RateX*2', AmountX: 'Ledger!$B2' }),
  )
  expect(b.sheet('Ledger').getRange('P1:P2').getValues()).toEqual([[20], [100]])
})

it('deleting a sheet does not substitute a workbook name for its local name', async () => {
  const file = trickyBook({}, { Factor: '3' }, { P1: { f: 'Ledger!Factor', v: 10 } })
  const b = await liveWorkbook(ledgerNames(file, { Factor: '10' }))
  await b.run('sheet.command.remove-sheet', b.at('Ledger'))
  expect(b.sheet('Ledger')).toBeFalsy()
  calculateNow(b.runtime)
  await b.settle()
  expect(b.sheet('Stock').getRange('P1').getValue()).toBe(10)
  const again = await liveWorkbook(await b.save(), 'again.xlsx')
  expect(again.sheet('Stock').getRange('P1').getValue()).toBe(10)
})

it('a formula cut to another sheet keeps its local name', async () => {
  const file = trickyBook({
    P1: { f: 'Year+YEAR(1)+TaxRate', v: 1902.25 },
    P2: { f: 'Costs', v: 4 },
  })
  const b = await liveWorkbook(ledgerNames(file, { Year: '2', Costs: '4' }))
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
  const file = trickyBook({ I1: { f: 'Year+YEAR(1)+TaxRate' } })
  const b = await liveWorkbook(ledgerNames(file, { Year: 'Ledger!$B$2' }))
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

it('the name dialog shows and takes a relative reference as the active cell reads it', async () => {
  const b = await liveWorkbook(
    trickyBook({ B5: 8, B6: 4, C5: 0, C6: 0 }, { RATE: 'Ledger!$B1', FIXED: 'Ledger!$B$5' }),
  )
  const names = namesProtection({
    univerRef: { current: b.runtime },
    lazyWorkbookRef: { current: b.state() },
    setMessage: () => {},
    setPendingEdits: () => {},
  })
  b.sheet('Ledger').getRange('C5').activate()
  const refs = () => names.definedNameRows().names.map(({ name, ref }) => [name, ref])
  expect(refs()).toEqual(
    expect.arrayContaining([
      ['RATE', 'Ledger!$B5'],
      ['FIXED', 'Ledger!$B$5'],
    ]),
  )
  expect(
    names.handleDefinedNameAction({
      kind: 'add',
      name: 'LEFT_ONE',
      ref: '=Ledger!B5',
      sheetId: null,
    }),
  ).toBeNull()
  expect(refs()).toContainEqual(['LEFT_ONE', 'Ledger!B5'])
  await perform(b, { kind: 'type', sheet: 'Ledger', row: 4, column: 2, text: '=LEFT_ONE' })
  await perform(b, { kind: 'type', sheet: 'Ledger', row: 5, column: 2, text: '=LEFT_ONE' })
  await b.settle()
  const value = (at: string) => b.sheet('Ledger').getRange(at).getValue()
  expect(['C5', 'C6'].map(value)).toEqual([8, 4])
}, 30000)

it('relative names follow inputs, fills and name edits', async () => {
  const b = await liveWorkbook(
    trickyBook(
      {
        B1: 7.5,
        B5: 8,
        B6: 4,
        C4: 0,
        C5: { f: 'HOURS_PER_DAY*$B$1', v: 1 },
        C7: 0,
        C10: { f: 'SUM(COLUMN_DATA_VALUES)', v: 1 },
        D6: { f: 'WRAPPED', v: 1 },
        E6: { f: 'LET(wrapped,1,wrapped+1)', v: 9 },
      },
      {
        HOURS_PER_DAY: 'Ledger!$B1',
        COLUMN_DATA_VALUES: 'Ledger!A$4:A$8',
        WRAPPED: 'Ledger!XFD1048576',
      },
    ),
  )
  const value = (at: string) => b.sheet('Ledger').getRange(at).getValue()
  expect(['C5', 'C10', 'D6', 'E6'].map(value)).toEqual([60, 60, 60, 2])
  await perform(b, { kind: 'type', sheet: 'Ledger', row: 4, column: 1, text: '6' })
  await b.settle()
  expect(['C5', 'C10', 'D6'].map(value)).toEqual([45, 45, 45])
  await b.run('sheet.command.auto-fill', {
    sourceRange: parseRange('C5'),
    targetRange: parseRange('C5:C6'),
    applyType: 'COPY',
  })
  await b.settle()
  expect(['C5', 'C6', 'C10'].map(value)).toEqual([45, 30, 75])
  b.sheet('Ledger').getRange('C5').activate()
  const { handleDefinedNameAction } = namesProtection({
    univerRef: { current: b.runtime },
    lazyWorkbookRef: { current: b.state() },
    setMessage: () => {},
    setPendingEdits: () => {},
  })
  expect(
    handleDefinedNameAction({
      kind: 'update',
      name: 'HOURS_PER_DAY',
      originalName: 'HOURS_PER_DAY',
      scopeSheetId: null,
      ref: 'Ledger!$B6',
    }),
  ).toBeNull()
  await b.settle()
  expect(value('C5')).toBe(30)
  await perform(b, { kind: 'type', sheet: 'Ledger', row: 5, column: 1, text: '2' })
  await b.settle()
  expect(value('C5')).toBe(15)
}, 30000)
