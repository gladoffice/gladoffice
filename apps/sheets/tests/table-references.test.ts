// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The engine computes table references and names, whatever moves (docs/spec/editors/spreadsheet.md,
// Table references). The answers were worked out by hand.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { calculateNow, setManualCalculation } from '../src/renderer/calc-options'
import { ruleMutations } from '../src/renderer/line-moves'
import { applyChangePlan } from '../src/renderer/op-executor'
import { trickyBook } from './helpers/formula-book'
import type { Edit } from './helpers/formula-oracle'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

const NAMES = {
  // spelled like a function or like a sheet
  Price: 'Ledger!$B$2:$B$5',
  Rate: 'Rates!$A$1',
  Year: '2000+Rate',
  Rates: 'Rates!$A$2',
  AllCosts: 'SUM(Items[Cost])',
}

/** A second table with a totals row, on the sheet whose formulas read both. */
const FEES = {
  M1: 'Name',
  N1: 'Fee',
  O1: 'Per\nunit',
  M2: 'p',
  N2: 1,
  O2: 10,
  M3: 'q',
  N3: 2,
  M4: 'r',
  N4: 3,
  O4: 20,
  M5: 'Total',
  N5: { f: 'SUBTOTAL(109,Fees[Fee])', v: 6 },
}
const READERS = {
  P1: { f: 'SUM(Items[Cost])', v: 15 },
  P2: { f: "SUM(Items[[Cost]:['# Left]])", v: 24 },
  P3: { f: 'SUM(Fees[Fee])+SUM(items[cost])', v: 21 },
  P4: { f: 'Fees[[#Totals],[Fee]]', v: 6 },
  P5: { f: 'ROWS(Fees[#All])*10+ROWS(Fees[])', v: 53 },
  P6: { f: 'INDEX(Items[[#Headers],[Cost]],1)&amp;"Items[Cost]"', v: 'CostItems[Cost]' },
  P7: { f: 'AllCosts*2', v: 30 },
  P8: { f: 'P1+1', v: 16 },
  P9: { f: 'B2*Rate+YEAR(1)', v: 2000 },
  P10: { f: 'SUM(Price)+Year', v: 3000.25 },
  P11: { f: 'Rates-Rates!A2', v: 0 },
  P12: { f: 'SUM(Fees[Per\r\nunit])', v: 30 },
  Q2: { f: 'Fees[[#This Row],[Fee]]*2', v: 2 },
  Q3: { f: 'Fees[[#This Row],[Fee]]*2', v: 4 },
  R3: { f: 'SUM(Fees[[#Headers],[Fee]]:Fees[[#This Row],[Fee]])', v: 3 },
}

function tablesBook(more = {}): Uint8Array {
  const parts = unzipSync(trickyBook({ ...FEES, ...READERS, ...more } as never))
  const edit = (part: string, from: string, to: string) => {
    parts[part] = strToU8(strFromU8(parts[part]!).replace(from, to))
  }
  const names = Object.entries(NAMES).map(([n, f]) => `<definedName name="${n}">${f}</definedName>`)
  edit('xl/workbook.xml', '</definedNames>', `${names.join('')}</definedNames>`)
  edit(
    'xl/worksheets/sheet1.xml',
    '</worksheet>',
    '<tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>',
  )
  const table = strFromU8(parts['xl/tables/table1.xml']!)
  parts['xl/tables/table2.xml'] = strToU8(
    table
      .replace(
        ' id="1" name="Items" displayName="Items" ref="A1:C4" totalsRowShown="0"',
        () => ' id="2" name="Fees" displayName="Fees" ref="M1:O5" totalsRowCount="1"',
      )
      .replace('<autoFilter ref="A1:C4"/>', '<autoFilter ref="M1:O4"/>')
      .replace(
        /<tableColumns[^]*<\/tableColumns>/,
        () =>
          '<tableColumns count="3"><tableColumn id="1" name="Name" totalsRowLabel="Total"/>' +
          '<tableColumn id="2" name="Fee" totalsRowFunction="sum"/>' +
          '<tableColumn id="3" name="Per_x000a_unit"/></tableColumns>',
      ),
  )
  parts['xl/worksheets/_rels/sheet1.xml.rels'] = strToU8(
    strFromU8(parts['xl/worksheets/_rels/sheet3.xml.rels']!).replace('table1', 'table2'),
  )
  const type = /<Override PartName="\/xl\/tables\/table1.xml"[^>]*>/
  const types = strFromU8(parts['[Content_Types].xml']!)
  edit(
    '[Content_Types].xml',
    '</Types>',
    `${type.exec(types)![0].replace('table1', 'table2')}</Types>`,
  )
  return zipSync(parts)
}

type Live = Awaited<ReturnType<typeof liveWorkbook>>
const typed = (sheet: string, row: number, column: number, text: string): Edit => ({
  kind: 'type',
  sheet,
  row,
  column,
  text,
})
const put = async (b: Live, sheet: string, a1: string, to: number) => {
  b.sheet(sheet).getRange(a1).setValue(to)
  await b.settle()
}
const insert = (sheet: string, at: number, count = 1, axis: 'row' | 'column' = 'row'): Edit => ({
  kind: 'insert',
  axis,
  sheet,
  at,
  count,
})
const value = (b: Live, sheet: string, a1: string) => b.sheet(sheet).getRange(a1).getValue()
/** P1 to P12 as they were in the file, but for those given. */
const reads = (changed: Record<number, number | string> = {}) =>
  Object.fromEntries(
    Array.from({ length: 12 }, (_, at) => [
      `P${at + 1}`,
      changed[at + 1] ?? READERS[`P${at + 1}` as 'P1'].v,
    ]),
  )
const shown = (b: Live) =>
  Object.fromEntries(Object.keys(reads()).map((a1) => [a1, value(b, 'Ledger', a1)]))
/** The answers on the screen, and in the file saved now when it is opened again. */
async function expectReads(b: Live, answers: ReturnType<typeof reads>) {
  await b.settle()
  expect(shown(b)).toEqual(answers)
  const again = await liveWorkbook(await b.save(), 'again.xlsx')
  expect(shown(again)).toEqual(answers)
  return again
}

describe('table references', () => {
  it('and names spelled like a function are computed at every step, and keep their text', async () => {
    const b = await liveWorkbook(tablesBook())
    const texts = () =>
      b
        .formulasShown()
        .flatMap(({ formula }) => (/\[|\b(Rate|Price)\b/.test(formula) ? [formula] : []))
    const before = texts()
    expect(before).toHaveLength(15)
    expect(shown(b)).toEqual(reads())
    expect(b.edits()).toEqual([])
    const did = async (edit: Edit | 'undo') => {
      expect(await (edit === 'undo' ? b.run('univer.command.undo') : perform(b, edit))).toBe(true)
      await b.settle()
    }

    await put(b, 'Stock', 'B3', 40)
    const edited = { 1: 51, 2: 60, 3: 57, 7: 102, 8: 52 }
    expect(shown(b)).toEqual(reads(edited))
    // a row in the table, still empty, then its cost
    await did(insert('Stock', 2))
    expect(shown(b)).toEqual(reads(edited))
    await put(b, 'Stock', 'B3', 100)
    const longer = { 1: 151, 2: 160, 3: 157, 7: 302, 8: 152 }
    expect(shown(b)).toEqual(reads(longer))
    await did(typed('Stock', 0, 1, 'Paid'))
    expect(shown(b)).toEqual(reads({ ...longer, 6: 'PaidItems[Cost]' }))
    await did('undo')
    await did(insert('Stock', 0, 2))
    await did(insert('Rates', 0))
    await put(b, 'Rates', 'A2', 3)
    // B2*Rate+YEAR(1), SUM(Price)+Year
    const all = { ...longer, 9: 3100, 10: 3003 }
    expect(texts()).toEqual(before)
    const again = await expectReads(b, reads(all))
    expect(again.cell('Ledger', 'P2')).toBe("=SUM(Items[[Cost]:['# Left]]) → 160")
    for (const _ of [1, 2, 3, 4, 5]) await did('undo')
    await did('undo')
    expect(shown(b)).toEqual(reads())
  }, 120_000)

  it('of one row read the row of their formula, also after rows and columns were added', async () => {
    const b = await liveWorkbook(tablesBook())
    await put(b, 'Ledger', 'N3', 20)
    await perform(b, insert('Ledger', 1))
    await perform(b, insert('Ledger', 13, 1, 'column'))
    await put(b, 'Ledger', 'O5', 30)
    await b.settle()
    // Q and R stand in R and S, Fee in O
    expect(['R3', 'R4', 'S4', 'O6'].map((a1) => value(b, 'Ledger', a1))).toEqual([2, 40, 21, 51])
    // typed as a person writes it
    await perform(b, typed('Ledger', 4, 17, '=Fees[@Fee]*3+Fees[@[Fee]]'))
    await b.settle()
    expect(value(b, 'Ledger', 'R5')).toBe(120)
    const saved = await b.save()
    expect(strFromU8(unzipSync(saved)['xl/worksheets/sheet1.xml']!)).toContain(
      '<f>Fees[[#This Row],[Fee]]*3+Fees[[#This Row],[Fee]]</f>',
    )
    const again = await liveWorkbook(saved, 'again.xlsx')
    expect(['R3', 'R4', 'S4', 'O6', 'R5'].map((a1) => value(again, 'Ledger', a1))).toEqual([
      2, 40, 21, 51, 120,
    ])
  }, 120_000)

  it('make a running total, from the file and typed, from the header or down to the totals', async () => {
    const fee = (part: string) => `Fees[[#${part}],[Fee]]`
    const down = `SUM(${fee('Headers')}:${fee('This Row')})`
    const up = `SUM(${fee('This Row')}:${fee('Totals')})`
    const whole = `ROWS(${fee('Headers')}:${fee('Totals')})`
    const own = Object.fromEntries(
      [2, 3, 4].flatMap((row) => [
        [`S${row}`, { f: down, v: [1, 3, 6][row - 2] }],
        [`T${row}`, { f: up, v: [12, 11, 9][row - 2] }],
      ]),
    )
    const b = await liveWorkbook(tablesBook({ ...own, U2: { f: whole, v: 5 } }))
    for (const row of [1, 2, 3])
      await perform(b, typed('Ledger', row, 21, `=SUM(Fees[[#Headers],[Fee]]:Fees[@Fee])`))
    // above the data and below it there is no such row
    await perform(b, typed('Ledger', 0, 21, `=${down}`))
    await perform(b, typed('Ledger', 7, 21, `=${down}`))
    const at = (columns: string, rows: number[]) =>
      columns.split('').map((column) => rows.map((row) => value(b, 'Ledger', `${column}${row}`)))
    await b.settle()
    expect(at('STV', [2, 3, 4])).toEqual([
      [1, 3, 6],
      [12, 11, 9],
      [1, 3, 6],
    ])
    expect(at('UV', [2])).toEqual([[5], [1]])
    for (const a1 of ['V1', 'V8']) expect(value(b, 'Ledger', a1)).toMatch(/^#/)
    await put(b, 'Ledger', 'N3', 20)
    expect(at('SV', [2, 3, 4])).toEqual([
      [1, 21, 24],
      [1, 21, 24],
    ])
    expect(at('T', [2, 3, 4])).toEqual([[48, 47, 27]])
    await perform(b, insert('Ledger', 2))
    await put(b, 'Ledger', 'N3', 5)
    expect(at('SV', [2, 4, 5])).toEqual([
      [1, 26, 29],
      [1, 26, 29],
    ])
    expect(at('U', [2])).toEqual([[6]])
    const saved = await b.save()
    expect(strFromU8(unzipSync(saved)['xl/worksheets/sheet1.xml']!)).toContain(`<f>${down}</f>`)
  }, 120_000)

  it('leave a running total of the file its value while its table has one row, and compute it again after', async () => {
    const down = 'SUM(Items[[#Headers],[Cost]]:Items[[#This Row],[Cost]])'
    const own = { E2: { f: down, v: 7 }, F2: { f: `IFERROR(${down},0)`, v: 7 } }
    const b = await liveWorkbook(trickyBook({}, {}, own))
    await put(b, 'Stock', 'B3', 6)
    await b.settle()
    const now = () => ['E2', 'F2'].map((a1) => value(b, 'Stock', a1))
    // the cost in the first row
    expect(now()).toEqual([5, 5])
    await perform(b, { kind: 'delete', axis: 'row', sheet: 'Stock', at: 2, count: 2 })
    await b.settle()
    expect(now()).toEqual([7, 7])
    const again = await liveWorkbook(await b.save(), 'again.xlsx')
    expect(['E2', 'F2'].map((a1) => value(again, 'Stock', a1))).toEqual([7, 7])
    await b.run('univer.command.undo')
    await b.settle()
    expect(now()).toEqual([5, 5])
  }, 120_000)

  it('may be a table alone, or a column alone inside of the table', async () => {
    const own = {
      Q8: { f: 'ROWS(Items)*100+SUM(Items)', v: 324 },
      Q9: { f: 'VLOOKUP("y",Items,2,FALSE)', v: 4 },
    }
    const b = await liveWorkbook(
      trickyBook({ ...own, Q1: { f: 'Items[[#This Row],[Cost]]*2', v: 7 } }, { Every: 'Items' }),
    )
    await put(b, 'Stock', 'B3', 40)
    expect(['Q8', 'Q9'].map((a1) => value(b, 'Ledger', a1))).toEqual([360, 40])
    await perform(b, typed('Ledger', 9, 16, '=ROWS(Every)&"Items"'))
    await perform(b, typed('Stock', 2, 2, '=[@Cost]*2'))
    await perform(b, typed('Stock', 3, 2, '=SUM([Cost])'))
    // beside the headers and below the last row
    await perform(b, typed('Stock', 0, 4, '=Items[@Cost]*2'))
    await perform(b, typed('Stock', 5, 4, '=Items[@Cost]*2'))
    // the reference alone, with a number below the table
    await put(b, 'Stock', 'B6', 99)
    await perform(b, typed('Stock', 5, 5, '=Items[@Cost]'))
    await b.settle()
    const answers = ['3Items', 80, 51, '#VALUE!', '#VALUE!', '#VALUE!']
    const now = (of: Live) => [
      value(of, 'Ledger', 'Q10'),
      ...['C3', 'C4', 'E1', 'E6', 'F6'].map((a1) => value(of, 'Stock', a1)),
    ]
    expect(now(b)).toEqual(answers)
    const saved = await b.save()
    expect(strFromU8(unzipSync(saved)['xl/worksheets/sheet3.xml']!)).toMatch(
      /<f>Items\[\[#This Row\],\[Cost\]\]\*2<\/f>.*<f>SUM\(Items\[Cost\]\)<\/f>/,
    )
    expect(now(await liveWorkbook(saved, 'again.xlsx'))).toEqual(answers)
  }, 120_000)

  it('make a total of the column alone in the totals row, typed and from the file', async () => {
    const b = await liveWorkbook(
      tablesBook({ N5: { f: 'SUBTOTAL(109,[Fee])', v: 6 }, P4: { f: 'N5*1', v: 6 } }),
    )
    const now = (of: Live) => ['N5', 'O5', 'P4'].map((a1) => value(of, 'Ledger', a1))
    await perform(b, typed('Ledger', 4, 14, '=SUBTOTAL(109,[Fee])'))
    await b.settle()
    expect(now(b)).toEqual([6, 6, 6])
    await put(b, 'Ledger', 'N3', 20)
    expect(now(b)).toEqual([24, 24, 24])
    // a row above the totals row belongs to the total, a hidden one does not
    await perform(b, insert('Ledger', 4))
    await put(b, 'Ledger', 'N5', 100)
    const moved = (of: Live) => ['N6', 'O6', 'P4'].map((a1) => value(of, 'Ledger', a1))
    expect(moved(b)).toEqual([124, 124, 124])
    b.sheet('Ledger').hideRows(1, 1)
    await b.settle()
    expect(moved(b)).toEqual([123, 123, 123])
    const saved = await b.save()
    // the file's own words stay
    expect(strFromU8(unzipSync(saved)['xl/worksheets/sheet1.xml']!)).toMatch(
      /<f>SUBTOTAL\(109,\[Fee\]\)<\/f>.*<f>SUBTOTAL\(109,Fees\[Fee\]\)<\/f>/,
    )
    expect(moved(await liveWorkbook(saved, 'again.xlsx'))).toEqual([123, 123, 123])
  }, 120_000)

  it('without a table are text outside one and on a copied sheet, and a defined name goes before a table', async () => {
    const b = await liveWorkbook(
      trickyBook({ Q1: { f: 'Items*2', v: 1 } }, { Items: 'Rates!$A$1' }),
    )
    await put(b, 'Rates', 'A1', 3)
    expect(value(b, 'Ledger', 'Q1')).toBe(6)
    await b.run('sheet.command.copy-sheet', b.at('Stock'))
    await b.settle()
    const names = b.runtime.univerAPI
      .getActiveWorkbook()!
      .getSheets()
      .map((s) => s.getSheetName())
    const copy = names.find((name) => /Copy/.test(name))!
    await put(b, copy, 'B2', 1000)
    // a file may not hold them as formulas
    const isText = async (sheet: string, a1: string, text: string, enter: () => unknown) => {
      b.messages.length = 0
      await enter()
      await b.settle()
      expect(b.messages.join()).toContain('entered as text')
      expect(b.cell(sheet, a1)).toBe(text)
    }
    await isText(copy, 'C2', '=[@Cost]*2', () => perform(b, typed(copy, 1, 2, '=[@Cost]*2')))
    await b.run('univer.command.undo')
    await b.run('univer.command.redo')
    expect(b.cell(copy, 'C2')).toBe('=[@Cost]*2')
    await isText('Rates', 'I9', '=SUM([Cost])', () =>
      perform(b, typed('Rates', 8, 8, '=SUM([Cost])')),
    )
    await isText('Rates', 'I11', '=[@Cost]*3', async () => {
      const change = {
        sheetId: b.sheet('Rates').getSheetId(),
        address: 'I11',
        before: { value: null },
        after: { value: null, formula: '=[@Cost]*3' },
      }
      const plan = {
        cellChanges: [change],
        structuralChanges: [],
        formatChanges: [],
        sheetRenames: [],
      }
      const context = {
        runtime: b.runtime,
        workbook: b.runtime.univerAPI.getActiveWorkbook()!,
        state: b.state(),
        lazyWorkbookRef: { current: b.state() },
        setMessage: (message: unknown) => b.messages.push(String(message)),
        setPendingEdits() {},
      }
      const done = await applyChangePlan(plan as never, context as never, { successMessage: null })
      expect(done).toMatchObject({ ok: true, notices: [expect.stringContaining('as text')] })
    })
    // brackets in a text name no column
    await perform(b, typed('Rates', 9, 8, '="[Cost]"&1'))
    await b.settle()
    expect(value(b, 'Rates', 'I10')).toBe('[Cost]1')
    const saved = await b.save()
    for (const [path, xml] of Object.entries(unzipSync(saved)))
      if (path.startsWith('xl/worksheets/sheet'))
        expect(strFromU8(xml)).not.toMatch(/<f>([^"<]*\()?\[/)
    const again = await liveWorkbook(saved, 'again.xlsx')
    expect([again.cell(copy, 'C2'), again.cell('Rates', 'I9')]).toEqual([
      '=[@Cost]*2',
      '=SUM([Cost])',
    ])
  }, 120_000)

  it('follow a renamed column, a renamed sheet and a table dragged whole', async () => {
    const b = await liveWorkbook(tablesBook())
    await perform(b, typed('Stock', 0, 1, 'Paid'))
    await perform(b, { kind: 'rename', sheet: 'Stock', to: "The table's place" })
    await perform(b, {
      kind: 'move',
      sheet: "The table's place",
      box: { r0: 0, c0: 0, r1: 3, c1: 2 },
      toSheet: "The table's place",
      row: 9,
      column: 6,
    })
    await put(b, "The table's place", 'H12', 40)
    await perform(b, typed('Ledger', 0, 18, '=MAX(Items[Paid])'))
    const answers = reads({ 1: 51, 2: 60, 3: 57, 6: 'PaidItems[Cost]', 7: 102, 8: 52 })
    const again = await expectReads(b, answers)
    expect(b.cell('Ledger', 'P1')).toBe('=SUM(Items[Cost]) → 51')
    expect(b.cell('Ledger', 'S1')).toBe('=MAX(Items[Paid]) → 40')
    expect(again.cell('Ledger', 'P1')).toBe('=SUM(Items[Paid]) → 51')
    expect(again.cell('Ledger', 'S1')).toBe('=MAX(Items[Paid]) → 40')
  }, 120_000)

  it('in the text of an INDIRECT are read, and follow the table', async () => {
    const b = await liveWorkbook(tablesBook())
    const typedFormulas = [
      '=SUM(INDIRECT("Items[Cost]"))',
      '=SUM(INDIRECT("Items["&B1&"]"))',
      '=ROWS(INDIRECT("Items"))',
      '=INDIRECT("Fees[[#Totals],[Fee]]")',
      '=INDIRECT("Items[None]")',
      '=SUM(INDIRECT("B2:B3"))',
      '=SUM(INDIRECT("Items[Cost]",FALSE))',
      '=SUM(INDIRECT("Items[Cost]",NA()))',
      '=SUM(INDIRECT({"Items[Cost]","B2"}))',
      '=Later',
    ]
    b.runtime.univerAPI
      .getActiveWorkbook()!
      .insertDefinedName('Later', '=SUM(INDIRECT("Items[Paid]"))')
    b.sheet('Ledger').getRange('B1').setValue('Cost')
    for (const [row, text] of typedFormulas.entries())
      await perform(b, typed('Ledger', row, 18, text))
    await b.settle()
    const answers = () => typedFormulas.map((_, at) => value(b, 'Ledger', `S${at + 1}`))
    const odd = ['#N/A', '#VALUE!', '#REF!']
    expect(answers()).toEqual([15, 15, 3, 6, '#REF!', 500, 15, ...odd])
    await put(b, 'Stock', 'B3', 40)
    expect(answers().slice(0, 3)).toEqual([51, 51, 3])
    await perform(b, insert('Stock', 2))
    await put(b, 'Stock', 'B3', 100)
    expect(answers()).toEqual([151, 151, 4, 6, '#REF!', 500, 151, ...odd])
    await perform(b, { kind: 'rename', sheet: 'Stock', to: "The table's place" })
    await b.settle()
    expect(answers().slice(0, 3)).toEqual([151, 151, 4])
    await perform(b, typed("The table's place", 0, 1, 'Paid'))
    await b.settle()
    expect(answers().at(-1)).toBe(151)
    // a name goes before a table, as in a formula
    b.runtime.univerAPI.getActiveWorkbook()!.insertDefinedName('Items', '=Rates!$A$1')
    await perform(b, typed('Ledger', 0, 19, '=ROWS(INDIRECT("Items"))'))
    await b.settle()
    expect(value(b, 'Ledger', 'T1')).toBe(1)
  }, 120_000)

  it('to a deleted sheet or column are #REF!, on the screen and in the file, until an Undo', async () => {
    const b = await liveWorkbook(tablesBook())
    await b.run('sheet.command.remove-sheet', b.at('Stock'))
    await b.settle()
    const gone = [1, 2, 3, 6, 7, 8].map((at) => [at, '#REF!'] as const)
    const answers = reads(Object.fromEntries(gone))
    const again = await expectReads(b, answers)
    expect(b.cell('Ledger', 'P1')).toBe('=SUM(Items[Cost]) → #REF!')
    expect(again.cell('Ledger', 'P3')).toBe('=SUM(Fees[Fee])+SUM(#REF!) → #REF!')
    await b.run('univer.command.undo')
    await perform(b, { kind: 'delete', axis: 'column', sheet: 'Stock', at: 2, count: 1 })
    await b.settle()
    expect(shown(b)).toEqual(reads({ 2: '#REF!' }))
  }, 120_000)

  it.each(['by the assistant', 'with its rows'])(
    'to a table made here and deleted %s are #REF! in the file, its name alone too',
    async (how) => {
      const b = await liveWorkbook(trickyBook())
      const { applyAiTableAdd, applyAiTableDelete } = await import('../src/renderer/workbook-ops')
      const sheetId = b.at('Ledger').subUnitId
      applyAiTableAdd(b.runtime, b.state(), { sheetId, range: 'A1:B5', name: 'Made' } as never)
      await perform(b, typed('Rates', 9, 9, '=SUM(Made[Amount])+ROWS(Made)'))
      await perform(b, typed('Rates', 10, 9, '=LET(made,1,made+1)&"Made"'))
      await b.settle()
      expect(value(b, 'Rates', 'J10')).toBe(1004)
      if (how === 'with its rows')
        await perform(b, { kind: 'delete', axis: 'row', sheet: 'Ledger', at: 0, count: 5 })
      else applyAiTableDelete(b.runtime, b.state(), { sheetId, tableName: 'Made' })
      await b.settle()
      const saved = strFromU8(unzipSync(await b.save())['xl/worksheets/sheet2.xml']!)
      expect(saved).toContain('<f>SUM(#REF!)+ROWS(#REF!)</f>')
      expect(saved).toMatch(/LET\(.*made\+1\)&amp;"Made"<\/f>/)
    },
    120_000,
  )

  it('on a copied sheet follow its own table after Redo', async () => {
    const b = await liveWorkbook(trickyBook())
    const { applyAiTableAdd } = await import('../src/renderer/workbook-ops')
    const sales = { sheetId: b.at('Ledger').subUnitId, range: 'A1:B5', name: 'Sales' }
    applyAiTableAdd(b.runtime, b.state(), { op: 'add_table', ...sales })
    await perform(b, typed('Ledger', 9, 9, '=SUM(Sales[Amount])'))
    await b.settle()
    await b.run('sheet.command.copy-sheet', b.at('Ledger'))
    await b.run('univer.command.undo')
    await b.run('univer.command.redo')
    const copy = b.runtime.univerAPI.getActiveWorkbook()!.getSheets()[1]!.getSheetName()
    await put(b, copy, 'B2', 900)
    expect(b.cell(copy, 'J10')).toBe('=SUM(Sales_2[Amount]) → 1500')
  })

  it('to a column deleted on a copied sheet are #REF! in the file', async () => {
    const b = await liveWorkbook(trickyBook({}, {}, { F2: { f: 'SUM(Items[Cost])', v: 15 } }))
    await b.run('sheet.command.copy-sheet', b.at('Stock'))
    await b.settle()
    const copy = b.runtime.univerAPI
      .getActiveWorkbook()!
      .getSheets()
      .map((sheet) => sheet.getSheetName())
      .find((name) => /Copy/.test(name))!
    await perform(b, { kind: 'delete', axis: 'column', sheet: copy, at: 1, count: 1 })
    await b.settle()
    const parts = unzipSync(await b.save())
    const xml = (part: string) => strFromU8(parts[`xl/${part}.xml`]!)
    expect(xml('worksheets/sheet3')).toContain('<f>SUM(Items[Cost])</f>')
    expect(xml('tables/table2')).not.toContain('name="Cost"')
    expect(xml('worksheets/sheet4')).toContain('<f>SUM(#REF!)</f>')
  }, 120_000)

  it('of a workbook calculated by hand wait for Calculate Now', async () => {
    const b = await liveWorkbook(tablesBook())
    setManualCalculation(b.runtime, true)
    await perform(b, insert('Stock', 2))
    await put(b, 'Stock', 'B3', 100)
    await b.settle()
    expect(value(b, 'Ledger', 'P1')).toBe(15)
    calculateNow(b.runtime)
    await b.settle()
    expect(shown(b)).toEqual(reads({ 1: 115, 2: 124, 3: 121, 7: 230, 8: 116 }))
  }, 120_000)

  it('to a table made here are computed, in a workbook without a name too', async () => {
    const parts = unzipSync(trickyBook())
    const xml = strFromU8(parts['xl/workbook.xml']!)
    parts['xl/workbook.xml'] = strToU8(xml.replace(/<definedNames>.*<\/definedNames>/, ''))
    const b = await liveWorkbook(zipSync(parts))
    const { applyAiTableAdd, applyAiTableRowAdd } = await import('../src/renderer/workbook-ops')
    const sheetId = b.at('Ledger').subUnitId
    applyAiTableAdd(b.runtime, b.state(), { sheetId, range: 'A1:B5', name: 'Made' } as never)
    await perform(b, typed('Ledger', 9, 9, "=SUM(Made[Amount])+SUM(Items['# Left])"))
    await b.settle()
    expect(value(b, 'Ledger', 'J10')).toBe(1009)
    // at its end
    applyAiTableRowAdd(b.runtime, b.state(), { sheetId, tableName: 'Made' } as never, ruleMutations)
    await put(b, 'Ledger', 'B6', 50)
    await b.settle()
    expect(value(b, 'Ledger', 'J11')).toBe(1059)
    const again = await liveWorkbook(await b.save(), 'again.xlsx')
    expect(value(again, 'Ledger', 'J11')).toBe(1059)
  }, 120_000)
})

it('SUM reads an inserted column by its generated name before and after saving', async () => {
  const b = await liveWorkbook(tablesBook())
  await perform(b, insert('Stock', 1, 2, 'column'))
  await put(b, 'Stock', 'C2', 17)
  await perform(b, typed('Ledger', 0, 18, '=SUM(Items[Column2])'))
  await b.settle()
  expect(value(b, 'Ledger', 'S1')).toBe(17)
  const again = await liveWorkbook(await b.save(), 'again.xlsx')
  expect(value(again, 'Ledger', 'S1')).toBe(17)
})
