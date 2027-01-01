// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Reference operators
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

const formulasOf = (bytes: Uint8Array) =>
  Object.fromEntries(
    [
      ...strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!).matchAll(
        /<c r="([A-Z]+\d+)"[^>]*><f[^>]*>([^<]*)<\/f>/g,
      ),
    ].map(([, at, formula]) => [at!, formula!]),
  )

it('the cells two references share are computed, follow an edit and keep their formula', async () => {
  const typed: [formula: string, value: unknown][] = [
    ['=SUM(B2:B5 A3:D4)', 400],
    ['=B:B 3:3', 100],
    ['=SUM(B2:B3 B4:B5)', '#NULL!'],
    ['=IFERROR(A2 B2,"none")', 'none'],
    // in a row that one of the two names, and not among the cells they share
    ['=SUM(B2:B5 2:13)', 1000],
    ['=SUM(Amounts Third)', 100],
    ['=SUM(Crossed)', 100],
    ['=SUM(Items[Cost] Stock!3:4)', 10],
    ['=SUM(B2:B5 OFFSET(A1,1,0,2,4))', 500],
    ['=SUM((B2:B5 3:3,B2))', 500],
    ['=SUM($B$2:$B$5 B3:B9)', 600],
    ['=AREAS((A1:B2,D4))', 2],
    ['=AREAS((B2:B5 3:3,D4,E1))+AREAS(A1)', 4],
    ['=AREAS((B2:B5 $B$3,C3))', 2],
    ['=SUM((B2:B5 $B$3,B2))', 500],
    ['=AREAS ((A1,B2))', 2],
    ['=SUM ( (B2,B3) )', 500],
    // spaces that say nothing
    ['=B2 + B3', 500],
    ['=SUM( B2 , B3 )', 500],
    ['=IF( B2 > 1 , "B2 B2" , 0 )', 'B2 B2'],
  ]
  const live = await liveWorkbook(
    trickyBook(
      {
        // a formula of the file is computed as one typed here
        L1: { f: 'SUM(B2:B5 A3:D4)', v: 400 },
      },
      {
        Amounts: 'Ledger!$B$2:$B$5',
        Crossed: 'Ledger!$B$2:$B$5 Ledger!$3:$3',
        Third: 'Ledger!$3:$3',
      },
    ),
  )
  const sheet = live.sheet('Ledger')
  typed.forEach(([f], at) => sheet.getRange(at, 12).setValue({ f }))
  await live.settle()
  const shown = () => typed.map((_, at) => live.cell('Ledger', `M${at + 1}`))
  expect(shown()).toEqual(typed.map(([formula, value]) => `${formula} → ${value}`))
  sheet.getRange('B3').setValue(150)
  await live.settle()
  expect(shown().slice(0, 2)).toEqual(['=SUM(B2:B5 A3:D4) → 450', '=B:B 3:3 → 150'])
  expect(shown()[5]).toBe('=SUM(Amounts Third) → 150')
  expect(live.cell('Ledger', 'L1')).toBe('=SUM(B2:B5 A3:D4) → 450')
  const saved = formulasOf(await live.save())
  expect(saved).toMatchObject({
    L1: 'SUM(B2:B5 A3:D4)',
    M2: 'B:B 3:3',
    M6: 'SUM(Amounts Third)',
    M12: 'AREAS((A1:B2,D4))',
    M16: 'AREAS ((A1,B2))',
    M19: 'SUM( B2 , B3 )',
  })
}, 60_000)

it('names of whole lines follow rows and columns put in and taken out', async () => {
  const names = { Amounts: 'Ledger!$B$2:$B$5', Third: 'Ledger!$3:$3', Second: 'Ledger!$B:$B' }
  const live = await liveWorkbook(trickyBook({}, names))
  const sheet = live.sheet('Ledger')
  sheet.getRange('M2').setValue({ f: '=SUM(Amounts Third)' })
  sheet.getRange('N2').setValue({ f: '=SUM(Second Third)' })
  const expectValues = async (...values: unknown[]) => {
    await live.settle()
    const row = live.sheet('Ledger').getRange('L2:N2').getValues()[0]!
    expect(row.filter((value) => value !== null && value !== '')).toEqual(values)
  }
  await expectValues(100, 100)
  sheet.insertRowBefore(2)
  await expectValues(100, 100)
  sheet.deleteRow(2)
  await expectValues(100, 100)
  sheet.deleteColumn(0)
  await expectValues(100, 100)
  sheet.deleteRow(2)
  await expectValues('#REF!', '#REF!')
  await live.run('univer.command.undo')
  await expectValues(100, 100)
}, 60_000)

it('filled formulas share cells by their own row, also where one end is fixed', async () => {
  const live = await liveWorkbook(trickyBook())
  const sheet = live.sheet('Ledger')
  sheet.getRange('K2').setValue({ f: '=SUM($B$2:$B$5 A2:C3)', si: 'fixed' })
  sheet.getRange('L2').setValue({ f: '=$B:$B 2:2', si: 'line' })
  for (const row of [3, 4, 5, 6]) {
    sheet.getRange(`K${row}`).setValue({ si: 'fixed' })
    sheet.getRange(`L${row}`).setValue({ si: 'line' })
  }
  await live.settle()
  const values = (column: string) =>
    [2, 3, 4, 5, 6].map((row) => live.sheet('Ledger').getRange(`${column}${row}`).getValue())
  expect(values('K')).toEqual([500, 400, 500, 200, '#NULL!'])
  expect(values('L')).toEqual([400, 100, 300, 200, 0])
  sheet.insertRowBefore(0)
  await live.settle()
  expect(live.cell('Ledger', 'K4')).toBe('=SUM($B$3:$B$6 A4:C5) → 400')
  expect(live.cell('Ledger', 'L5')).toBe('=$B:$B 5:5 → 300')
}, 60_000)
