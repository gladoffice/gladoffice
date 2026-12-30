// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Which formulas of the file the engine computes, which are held, and what one that throws does to
// the others (docs/spec/editors/spreadsheet.md, Held values). The answers were worked out by hand.
import { functionMath, type BaseFunction } from '@univerjs/engine-formula'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyAiPivotAdd } from '../src/renderer/workbook-ops'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

type Live = Awaited<ReturnType<typeof liveWorkbook>>
const put = async (b: Live, sheet: string, a1: string, to: number | string) => {
  const isFormula = typeof to === 'string' && to.startsWith('=')
  b.sheet(sheet)
    .getRange(a1)
    .setValue(isFormula ? { f: to } : to)
  await b.settle()
}
const values = (b: Live, at: string, sheet = 'Ledger') =>
  at.split(' ').map((a1) => b.sheet(sheet).getRange(a1).getValue())
const cellXml = (bytes: Uint8Array, a1: string, sheet = 1) =>
  new RegExp(`<c r="${a1}"[^>]*?(?:/>|>[^]*?</c>)`).exec(
    strFromU8(unzipSync(bytes)[`xl/worksheets/sheet${sheet}.xml`]!),
  )?.[0]

it('TEXT keeps the saved result for an unsupported literal format only', async () => {
  const b = await liveWorkbook(
    trickyBook({
      P1: { f: 'TEXT(B2,"[h]:mm [h]")', v: '#VALUE!' },
      P2: { f: 'TEXT(B2,"[h]:mm;-[h]:mm")', v: '9600:00' },
      P3: { f: 'TEXT(B2,"|#_#/#|")', v: 'saved' },
      P4: { f: 'TEXT(B2,"|#%e-#|")', v: 'saved' },
      P5: { f: 'TEXT(B2,"[h]"" [h]""")', v: '9600 [h]' },
      P6: { f: 'TEXT(B2,"#""°F")', v: 'saved' },
    }),
  )
  await put(b, 'Ledger', 'B2', 2)
  // a code that is no format is an error
  expect(values(b, 'P1 P2 P3 P4 P5 P6')).toEqual([
    '#VALUE!',
    '48:00',
    'saved',
    'saved',
    '48 [h]',
    '#VALUE!',
  ])
})

describe('a formula that throws', () => {
  it('stops no other: held to the value of the file, or an error without one', async () => {
    const functions = functionMath as [typeof BaseFunction, string][]
    const acosh = functions.find(([, name]) => name === 'ACOSH')![0]
    const calculate = vi.spyOn(acosh.prototype, 'calculate').mockImplementation(() => {
      throw new Error('no answer')
    })
    const b = await liveWorkbook(
      trickyBook({
        P1: { f: 'ACOSH(B2)', v: 7 },
        P2: { f: 'P1+B2', v: 407 },
        P3: { f: 'ACOSH(B2)' },
        P4: { f: 'SUM(B2:B5)', v: 1000 },
      }),
    )
    await put(b, 'Ledger', 'B2', 500)
    await put(b, 'Ledger', 'X1', '=ACOSH(B2)')
    expect(calculate).toHaveBeenCalled()
    expect(values(b, 'P1 P2 P3 P4 C2 X1')).toEqual([7, 507, '#VALUE!', 1100, 125, '#VALUE!'])
    expect(b.messages.at(-1)).toMatch(/last calculation in Excel.* \(.*Ledger!P1/)
    const saved = await b.save()
    expect(cellXml(saved, 'P1')).toBe('<c r="P1"><f>ACOSH(B2)</f><v>7</v></c>')
    // Excel may know better than an error made up here
    for (const a1 of ['P3', 'X1']) expect(cellXml(saved, a1)).toMatch(/ACOSH\(B2\)<\/f><\/c>$/)
    expect(strFromU8(unzipSync(saved)['xl/workbook.xml']!)).toContain('fullCalcOnLoad="1"')
    // it answers when the inputs are others
    calculate.mockRestore()
    await put(b, 'Ledger', 'B2', 1)
    expect(values(b, 'P1 P2 P3 X1')).toEqual([0, 1, 0, 0])
    expect(cellXml(await b.save(), 'P1')).toBe('<c r="P1"><f>ACOSH(B2)</f></c>')
  }, 60_000)

  it('has the value of the file again, also after it was computed here', async () => {
    const acosh = (functionMath as [typeof BaseFunction, string][]).find(
      ([, name]) => name === 'ACOSH',
    )![0]
    const b = await liveWorkbook(
      trickyBook({ P1: { f: 'ACOSH(B2)', v: 7 }, P2: { f: 'P1+B2', v: 407 } }),
    )
    await put(b, 'Ledger', 'B2', 1)
    expect(values(b, 'P1 P2')).toEqual([0, 1])
    // two rows down, as the file's value goes with its cell
    b.sheet('Ledger').insertRows(0, 2)
    await b.settle()
    const calculate = vi.spyOn(acosh.prototype, 'calculate').mockImplementation(() => {
      throw new Error('no answer')
    })
    await put(b, 'Ledger', 'B4', 500)
    expect(values(b, 'P3 P4')).toEqual([7, 507])
    expect(cellXml(await b.save(), 'P3')).toBe('<c r="P3"><f>ACOSH(B4)</f><v>7</v></c>')
    calculate.mockRestore()
  }, 60_000)

  it('is one too deep for the stack', async () => {
    const chain = Array.from({ length: 2_700 }, () => 'A2').join('+')
    const text = Array.from({ length: 2_700 }, () => 'A2').join('&amp;')
    const b = await liveWorkbook(
      trickyBook({
        P1: { f: chain, v: 7 },
        P2: { f: chain },
        P3: { f: text, v: 'c' },
        P4: { f: 'SUM(B2:B5)', v: 1000 },
        // the deepest that Excel's 8,192 characters allow
        P5: { f: `${'-'.repeat(8_000)}B2`, v: 400 },
      }),
    )
    await put(b, 'Ledger', 'B2', 500)
    await put(b, 'Ledger', 'X1', `=${'-'.repeat(8_000)}B2`)
    await put(b, 'Ledger', 'X2', `=${Array.from({ length: 2_500 }, () => 'B3').join('+')}`)
    const at = 'P1 P2 P3 P4 P5 X1 X2'
    expect(values(b, at)).toEqual([7, '#VALUE!', 'c', 1100, 400, '#VALUE!', 250_000])
  }, 60_000)
})

it('a formula over whole columns of a sheet is right after the sheet is renamed', async () => {
  const b = await liveWorkbook(
    trickyBook({
      P1: { f: 'SUMPRODUCT(SUMIF(Stock!A:A,L1:L9,Stock!B:B))', v: 15 },
      L1: 'x',
      L2: 'y',
      L3: 'z',
    }),
  )
  b.sheet('Stock').setName('Inventory')
  await b.settle()
  // the first cost was 5
  await put(b, 'Inventory', 'B2', 50)
  expect(b.sheet('Ledger').getRange('P1').getFormula()).toContain('Inventory!A:A')
  expect(values(b, 'P1')).toEqual([60])
  await put(b, 'Ledger', 'P2', '=SUMPRODUCT(SUMIF(Inventory!A:A,L1:L9,Inventory!B:B))')
  expect(values(b, 'P2')).toEqual([60])
  expect(cellXml(await b.save(), 'P1')).toContain('Inventory!A:A')
}, 60_000)

it('LET and LAMBDA are right at every step, from the file and typed', async () => {
  // the first cost is 5, then 50
  const forms: [formula: string, before: number, after: number][] = [
    ['LET(x,Items[Cost],SUM(x))', 15, 60],
    ['LET(y,Stock!$B$2:$B$4,SUM(y))', 15, 60],
    ['LET(x,SUM(Items[Cost]),x+1)', 16, 61],
    ['LAMBDA(x,SUM(x))(Items[Cost])', 15, 60],
    ['LET(x,Costs,SUM(x))', 15, 60],
    ['LET(x,Stock!B2,x+10)', 15, 60],
    ['LET(rate,B2,rate+1)', 401, 401],
    ['LAMBDA(rate,rate+1)(B2)', 401, 401],
    // a table's name alone, and a variable that is spelled like the table
    ['LET(x,Items,SUM(x))', 24, 69],
    ['LET(x,1,SUM(Items,x))', 25, 70],
    ['LET(x,B2,items,x+1,SUM(items,1))', 402, 402],
    ['LAMBDA(items,items+1)(B2)', 401, 401],
  ]
  const inFile = (formula: string) =>
    formula.replace(/LET|LAMBDA/, '_xlfn.$&').replace(/\b(?:x|y|rate|items)\b/g, '_xlpm.$&')
  const cells = forms.map(([f, v], at) => [`P${at + 20}`, { f: inFile(f), v }])
  const b = await liveWorkbook(trickyBook(Object.fromEntries(cells), { Rate: '7' }))
  const ledger = b.sheet('Ledger')
  forms.forEach(([f], at) => ledger.getRange(`R${at + 20}`).setValue({ f: `=${f}` }))
  await b.settle()
  const now = () => forms.map(([f], at) => [f, ...values(b, `P${at + 20} R${at + 20}`)])
  expect(now()).toEqual(forms.map(([f, before]) => [f, before, before]))
  await put(b, 'Stock', 'B2', 50)
  // of the file, any LAMBDA is held, and a LET that computes with a variable where a range is read
  const held = (f: string) => f.includes('LAMBDA') || f.endsWith('x+1)')
  expect(now()).toEqual(forms.map(([f, was, after]) => [f, held(f) ? was : after, after]))
}, 60_000)

it('a LAMBDA behind a name is held too', async () => {
  const names = {
    Twice: '_xlfn.LAMBDA(_xlpm.v,_xlpm.v*2)',
    Nest: '_xlfn.LAMBDA(_xlpm.x,_xlfn.LAMBDA(_xlpm.y,_xlpm.x+_xlpm.y)(1)+_xlpm.x)',
  }
  const cells = {
    P1: { f: 'Twice(B2)', v: 800 },
    P2: { f: 'Nest(B2)', v: 801 },
    P3: { f: 'SUM(Nest(B2),1)', v: 802 },
  }
  const b = await liveWorkbook(trickyBook(cells, names))
  expect(values(b, 'P1 P2 P3')).toEqual([800, 801, 802])
  await put(b, 'Ledger', 'B2', 500)
  expect(values(b, 'P1 P2 P3')).toEqual([800, 801, 802])
  expect(b.messages.join()).toContain('last calculation in Excel')
}, 60_000)

it('a sum over sheets keeps its value, whatever sheet comes between', async () => {
  const f = 'SUM(Rates:Stock!B2)*2'
  const b = await liveWorkbook(trickyBook({ P1: { f, v: 10 }, P2: { f: 'P1+1', v: 11 } }))
  const { unitId } = b.at('Ledger')
  await b.run('sheet.command.insert-sheet', { unitId, index: 2, sheet: { id: 'n', name: 'New' } })
  await put(b, 'New', 'B2', 3)
  await put(b, 'Ledger', 'P3', '=SUMPRODUCT(COUNTIF(New!B:B,New!B1:B9))')
  expect(values(b, 'P3')).toEqual([1])
  expect(values(b, 'E7 P1 P2')).toEqual([5, 10, 11])
  expect(b.messages.join()).toContain('last calculation in Excel')
  expect(cellXml(await b.save(), 'P1')).toBe(`<c r="P1"><f>${f}</f><v>10</v></c>`)
}, 60_000)

it('a formula of a copied sheet that names a table keeps its value, and says so', async () => {
  const own = {
    F2: { f: 'SUM(Items[Cost])', v: 15 },
    F3: { f: 'Items[[#This Row],[Cost]]*2', v: 8 },
    F4: { f: 'SUM(B2:B4)', v: 15 },
  }
  const b = await liveWorkbook(trickyBook({}, {}, own))
  // the copy has the value of the file, not the one computed since
  await put(b, 'Stock', 'B2', 6)
  await b.run('sheet.command.copy-sheet', b.at('Stock'))
  await b.settle()
  const sheets = b.runtime.univerAPI.getActiveWorkbook()!.getSheets()
  const copy = sheets.map((sheet) => sheet.getSheetName()).find((name) => /Copy/.test(name))!
  await put(b, copy, 'B3', 500)
  await put(b, 'Ledger', 'P3', `=SUMPRODUCT(COUNTIF('${copy}'!B:B,'${copy}'!B2:B10))`)
  expect(values(b, 'P3')).toEqual([5])
  await put(b, 'Stock', 'B2', 50)
  expect(values(b, 'F2 F3 F4', copy)).toEqual([15, 8, 512])
  expect(values(b, 'F2 F3 F4', 'Stock')).toEqual([60, 8, 60])
  expect(b.messages.join()).toContain('last calculation in Excel')
  const saved = cellXml(await b.save(), 'F2', 4)
  expect(saved).toMatch(/<f>SUM\((?!Items\[)[^[]+\[Cost\]\)<\/f><v>15<\/v>/)
}, 60_000)

it('a one-cell array counts blanks below the grid', async () => {
  const file = trickyBook({
    I1: { f: 'SUM(--ISBLANK(A:A))', ref: 'I1', v: 1048571 },
    I2: { f: 'I1+1', v: 1048572 },
  })
  expect(values(await liveWorkbook(file), 'I1 I2')).toEqual([1048571, 1048572])
})

it('a one-cell array sums the products again when an operand changes', async () => {
  const f = 'SUM(B2:B4*C2:C4)'
  const file = trickyBook({
    D1: 'Total',
    I1: { f, ref: 'I1', v: 65000 },
    I2: { f, v: 40000 },
    I3: { f: 'I1+1', v: 65001 },
  })
  const b = await liveWorkbook(file)
  expect(await b.save()).toEqual(file)
  await put(b, 'Ledger', 'B2', 500)
  expect(values(b, 'I1 I2 I3')).toEqual([87500, 40000, 87501])
  expect(cellXml(await b.save(), 'I1')).toBe(cellXml(file, 'I1'))
})

it('editing an array preserves its fixed range or dynamic marker', async () => {
  const b = await liveWorkbook(trickyBook())
  await put(b, 'Ledger', 'F1', '=B2:B4*3')
  await put(b, 'Ledger', 'G1', '=B2:B4*3')
  const saved = await b.save()
  expect(cellXml(saved, 'F1')).toBe('<c r="F1"><f t="array" ref="F1:F3">B2:B4*3</f></c>')
  expect(cellXml(saved, 'G1')).toBe('<c r="G1" cm="1"><f t="array" ref="G1">B2:B4*3</f></c>')
})

describe('a formula typed here', () => {
  it('that fills more cells than its own does so in the file', async () => {
    const b = await liveWorkbook(trickyBook({}, { Price: 'Ledger!$B$2:$B$5' }))
    for (const [a1, f] of [
      ['X8', '=B2:B5*2'],
      ['Y2', '=Price*2'],
      ['Z8', '=Items[Cost]'],
      ['W2', '=B2:B5*2'],
      ['W2', '=B2*2'],
      ['V3', 'here'],
      ['V2', '=B2:B5*2'],
    ] as const)
      await put(b, 'Ledger', a1, f)
    const at = 'X8 X9 X11 Y2 Y3 Z8 Z9 W2 W3 V2 V3 V4'
    const spilled = [800, 200, 400, 800, 200, 5, 4, 800, null, '#SPILL!', 'here', null]
    expect(values(b, at)).toEqual(spilled)
    const saved = await b.save()
    for (const a1 of ['X8', 'Y2', 'Z8', 'V2'])
      expect(cellXml(saved, a1), a1).toMatch(
        new RegExp(`^<c r="${a1}" cm="1"><f t="array" ref="${a1}">[^<]+</f></c>$`),
      )
    expect(cellXml(saved, 'W2')).toBe('<c r="W2"><f>B2*2</f></c>')
    const again = await liveWorkbook(saved, 'again.xlsx')
    expect(values(again, at)).toEqual(spilled)
    await put(again, 'Ledger', 'B2', 500)
    expect(values(again, 'X8 X9 Y2')).toEqual([1000, 200, 1000])
  }, 60_000)
})

it('GETPIVOTDATA finds a PivotTable made since the file was opened', async () => {
  const b = await liveWorkbook(trickyBook())
  applyAiPivotAdd(b.runtime, b.state(), {
    op: 'add_pivot',
    sheetId: b.at('Ledger').subUnitId,
    sourceRange: 'A1:B5',
    targetSheetId: b.at('Rates').subUnitId,
    targetCell: 'F1',
    rowFields: ['Item'],
    values: [{ field: 'Amount', agg: 'sum' }],
  })
  await put(b, 'Rates', 'J1', '=GETPIVOTDATA("Amount",F1,"Item","d")')
  expect(values(b, 'J1', 'Rates')).toEqual([300])
}, 60_000)

it('single_criteria_extend_from_first_cell', async () => {
  const b = await liveWorkbook(
    trickyBook({
      P1: 1,
      Q1: 2,
      R1: 3,
      P2: 4,
      Q2: 5,
      R2: 6,
      S1: { f: 'SUMIF(P1:R1,">0",P2:P2)' },
      S2: { f: 'AVERAGEIF(P1:R1,">0",P2:P2)' },
      S3: { f: 'SUMIF(P1:R1,">0",$P$2:P2)' },
    }),
  )
  expect(values(b, 'S1 S2')).toEqual([15, 5])
  await b.run('sheet.command.auto-fill', {
    sourceRange: parseRange('S3'),
    targetRange: parseRange('S3:S5'),
    applyType: 'COPY',
  })
  await b.settle()
  expect(values(b, 'S3 S4')).toEqual([15, 15])
  await put(b, 'Ledger', 'R2', 9)
  expect(values(b, 'S1 S2')).toEqual([18, 6])
})

it('multiple_criteria_require_equal_shapes', async () => {
  const b = await liveWorkbook(
    trickyBook({
      P1: 1,
      Q1: 2,
      R1: 3,
      P2: 4,
      Q2: 5,
      R2: 6,
      S1: { f: 'SUMIFS(P1:Q1,P1:R1,">0")' },
      S2: { f: 'AVERAGEIFS(P1:Q1,P1:R1,">0")' },
      S3: { f: 'MAXIFS(P1:Q1,P1:R1,">0")' },
      S4: { f: 'MINIFS(P1:Q1,P1:R1,">0")' },
      S5: { f: 'COUNTIFS(P1:Q1,1,P1:P2,1)' },
      S6: { f: 'SUMIFS(P:P,Q:Q,">0")' },
      S7: { f: 'COUNTIFS(P:P,">0",Q:Q,">0")' },
    }),
  )
  expect(values(b, 'S1 S2 S3 S4 S5 S6 S7')).toEqual([
    '#VALUE!',
    '#VALUE!',
    '#VALUE!',
    '#VALUE!',
    '#VALUE!',
    5,
    2,
  ])
})

it('round_decimal_halves_away_from_zero', async () => {
  const b = await liveWorkbook(
    trickyBook({
      S1: { f: 'ROUND(1.005,2)' },
      S2: { f: 'ROUND(-1.005,2)' },
      S3: { f: 'ROUND(2.675,2)' },
      S4: { f: 'ROUND(1.45,1)' },
      S5: { f: 'ROUND(0.285,2)' },
      S6: { f: 'ROUND(1.00499999999999,2)' },
      S7: { f: 'ROUND(125,-1)' },
      S8: { f: 'ROUNDUP(0.07,2)' },
      S9: { f: 'ROUNDDOWN(0.29,2)' },
      S10: { f: 'TRUNC(0.29,2)' },
      S11: { f: 'MROUND(10,4)' },
      S12: { f: 'INT(-1.2)' },
      S13: { f: 'CEILING(0.07,0.01)' },
      S14: { f: 'FLOOR(0.29,0.01)' },
      S15: { f: 'FIXED(1.005,2)' },
      S16: { f: 'DOLLAR(1.005,2)' },
    }),
  )
  expect(values(b, 'S1 S2 S3 S4 S5 S6 S7 S8 S9 S10 S11 S12 S13 S14 S15 S16')).toEqual([
    1.01,
    -1.01,
    2.68,
    1.5,
    0.29,
    1,
    130,
    0.07,
    0.29,
    0.29,
    12,
    -2,
    0.07,
    0.29,
    '1.01',
    '$1.01',
  ])
})

it('trim_collapses_ascii_spaces_only', async () => {
  const b = await liveWorkbook(
    trickyBook({ S1: { f: 'TRIM("  Ann  Lee  ")' }, S2: { f: 'TRIM(TRUE)' } }),
  )
  expect(values(b, 'S1 S2')).toEqual(['Ann Lee ', 'TRUE'])
})

it('sum_union_reads_both_areas', async () => {
  const b = await liveWorkbook(
    trickyBook({ P1: 1, Q1: 2, R1: 3, P2: 4, Q2: 5, R2: 6, S1: { f: 'SUM((P1:P2,R1:R2))' } }),
  )
  expect(values(b, 'S1')).toEqual([14])
})

it('windows_characters_and_unicode', async () => {
  const b = await liveWorkbook(
    trickyBook({
      S1: { f: 'CHAR(13)&amp;CHAR(10)' },
      S2: { f: 'CHAR(128)' },
      S3: { f: 'CODE("€")' },
      S4: { f: 'CHAR(0)' },
      S5: { f: 'CHAR(256)' },
      S6: { f: 'CHAR(255)' },
      S7: { f: 'UNICHAR(128512)' },
      S8: { f: 'UNICODE("😀")' },
    }),
  )
  expect(values(b, 'S1 S2 S3 S4 S5 S6 S7 S8')).toEqual([
    '\r\n',
    '€',
    128,
    '#VALUE!',
    '#VALUE!',
    'ÿ',
    '😀',
    128512,
  ])
})

it('month_offsets_reject_text_before_date_bounds', async () => {
  const b = await liveWorkbook(
    trickyBook({
      S1: { f: 'EDATE(U1,"abc")' },
      S2: { f: 'EOMONTH(U1,"abc")' },
    }),
  )
  expect(values(b, 'S1 S2')).toEqual(['#VALUE!', '#VALUE!'])
})

it('sum_propagates_deleted_endpoints', async () => {
  const b = await liveWorkbook(
    trickyBook({
      S1: { f: 'SUM(#REF!:#REF!)' },
      S2: { f: 'SUM(#REF!)' },
    }),
  )
  expect(values(b, 'S1 S2')).toEqual(['#REF!', '#REF!'])
})

it('logical_text_arguments', async () => {
  const b = await liveWorkbook(
    trickyBook({
      P1: { f: 'AND(TRUE,"bad")' },
      P2: { f: 'OR(TRUE,"bad")' },
      P3: { f: 'AND(TRUE,B2)' },
      P4: { f: 'OR(FALSE,B2)' },
      P5: { f: 'OR(FALSE,"TRUE")' },
      P6: { f: 'AND(TRUE,"FALSE")' },
    }),
  )
  await put(b, 'Ledger', 'B2', 'bad')
  expect(values(b, 'P1 P2 P3 P4 P5 P6')).toEqual(['#VALUE!', '#VALUE!', 1, 0, 1, 0])
})
