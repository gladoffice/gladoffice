// SPDX-License-Identifier: Apache-2.0
// Functions whose live results differed from Excel's, fixed in the editor's Univer patch layer.
// Fixture values are cells of the Sheets corpus with the results Excel cached
// (tools/sheets-fidelity); each case names its file and cell.
import { readFileSync } from 'node:fs'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import {
  parsePivotDefinition,
  type PivotDefinition,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { describe, expect, it } from 'vitest'

import { FALLBACK_CATALOG } from '../src/chrome/function-fallback'
import '../src/renderer/formula-null-result'
import { installFormulaExcelFixes, roundToMultiple } from '../src/renderer/formula-excel-fixes'
import { groupBy, installExtraFunctions } from '../src/renderer/formula-extra-functions'
import { buildFunctionCatalog } from '../src/renderer/function-catalog'
import { regexBudget, regexTest } from '../src/renderer/regex-subset'
import cases from './regextest-cases.json'

/** A table the headless engine's tests read too. */
const shared = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../packages/sheets-core/tests/${name}.json`, import.meta.url),
      'utf8',
    ),
  )
type Table = { cells: Record<string, unknown>; cases: Record<string, number | string | boolean> }
const bonds: Table = shared('bonds-excel')
const nested: Table = shared('nested-arrays')
const everyday: Table = shared('everyday-excel')
const fixedDollar = shared('fixed-dollar')

const REGEXTEST_CASES = cases as {
  text?: string
  textFormula?: string
  pattern: string
  case?: number | string
  expect: boolean | string
}[]
import { installDateFunctions } from '../src/renderer/formula-functions'
import { computeWorkbook } from './helpers/univer-formulas'

/** Each formula in a column of its own sheet next to `cells`; the results in order. */
async function results(
  formulas: readonly string[],
  cells: Record<string, unknown> = {},
  options: {
    hiddenRows?: number[]
    date1904?: boolean
    kept?: Parameters<typeof installFormulaExcelFixes>[1]
    pivots?: readonly PivotDefinition[]
    path?: string
  } = {},
): Promise<unknown[]> {
  const sheet: Record<string, unknown> = { ...cells }
  formulas.forEach((formula, index) => (sheet[`Z${index + 1}`] = formula))
  const book = await computeWorkbook(
    { Sheet1: { cells: sheet, hiddenRows: options.hiddenRows ?? [] } },
    (runtime) => [
      installDateFunctions(runtime, () => options.date1904 === true),
      installFormulaExcelFixes(runtime, options.kept),
      installExtraFunctions(runtime, {
        path: () => options.path ?? null,
        pivots: () => options.pivots ?? [],
      }),
    ],
  )
  try {
    return formulas.map((_, index) => book.value('Sheet1', `Z${index + 1}`))
  } finally {
    book.dispose()
  }
}

it('an array inside a function may be larger than the grid', async () => {
  const cases = {
    '=SUM(SEQUENCE(1000))': 500_500,
    '=SUM(INDEX(SEQUENCE(1000,3),0,2))': 1_499_500 + 1000,
    '=SUM(CHOOSECOLS(SEQUENCE(1000,3),1,-1))': 3_001_000,
    '=SUM(SEQUENCE(1,1000))': 500_500,
    '=SUM(RANDARRAY(1000,30,1,1))': 30_000,
    // Excel's sheet has 1,048,576 rows
    '=SUM(SEQUENCE(1048577))': '#REF!',
    '=SEQUENCE(1000)': '#SPILL!',
  }
  expect(await results(Object.keys(cases))).toEqual(Object.values(cases))
})

it('CHOOSECOLS and CHOOSEROWS take a list of positions', async () => {
  const cells = { A1: 1, B1: 2, C1: 3, A2: 40, B2: 50, C2: 60 }
  const cases = {
    '=SUM(CHOOSECOLS(A1:C2,{1,3}))': 104,
    '=SUM(CHOOSECOLS(A1:C2,SEQUENCE(2),-1))': 156,
    '=SUM(CHOOSEROWS(A1:C2,{2;2}))': 300,
    '=INDEX(CHOOSECOLS(A1:C2,{3,1}),2,1)': 60,
    '=SUM(CHOOSECOLS(A1:C2,{1,4}))': '#VALUE!',
    '=SUM(CHOOSECOLS(A1:C2,A1:B1))': 93,
    '=SUM(CHOOSECOLS(A1:C2,"2"))': 52,
    '=SUM(CHOOSECOLS(A1:C2,1/0))': '#DIV/0!',
    '=COUNTA(CHOOSEROWS(A1:C3,3,1))': 3,
    '=SUM(CHOOSECOLS(7,{1,-1}))': 14,
    // more positions than a call takes arguments
    '=SUM(CHOOSEROWS(SEQUENCE(150000),SEQUENCE(150000)))': 11_250_075_000,
    '=SUM(CHOOSECOLS(SEQUENCE(1,3),SEQUENCE(150000,1,3,0)))': 450_000,
  }
  expect(await results(Object.keys(cases), cells)).toEqual(Object.values(cases))
})

it('whole columns, unequal areas and numbers in brackets count as in Excel', async () => {
  const cells = { A1: 1, A2: 2, A3: 3, B1: 4, B2: 5, B3: 6, C1: '(1,234.5)' }
  const cases = {
    '=ROWS(A:A)': 1_048_576,
    '=ROWS(A:C)+COLUMNS(A:C)': 1_048_579,
    '=COLUMNS(2:3)': 16_384,
    '=ROWS(2:3)': 2,
    '=ROWS(A2:B3)': 2,
    '=COLUMNS({1,2,3})': 3,
    '=ROWS(5)': 1,
    '=SUMPRODUCT(A1:A3,B1:B3)': 32,
    '=SUMPRODUCT(A:A,B:B)': 32,
    '=SUMPRODUCT((A1:A3>1)*1,B1:B3)': 11,
    '=SUMPRODUCT(A1:A3,B1:B2)': '#VALUE!',
    '=SUMPRODUCT(A1:B3,A1:A3)': '#VALUE!',
    '=VALUE("(5)")': -5,
    '=VALUE(C1)': -1234.5,
    '=VALUE("(-5)")': '#VALUE!',
    '=VALUE("5")': 5,
  }
  const actual = await results(Object.keys(cases), cells)
  Object.entries(cases).forEach(([formula, expected], i) =>
    expect.soft(actual[i], formula).toBe(expected),
  )
})

it('bonds_excel', async () => {
  const actual = await results(Object.keys(bonds.cases), bonds.cells)
  Object.entries(bonds.cases).forEach(([formula, expected], i) => {
    expect.soft(actual[i], formula).toBe(expected)
  })
})

it('keeps month-end coupons in a 1904 workbook', async () => {
  const formulas = ['=COUPPCD(C1+1,C2,2)-C1', '=COUPNCD(C1,C2,2)-C2', '=COUPDAYS(C1,C2,2,1)']
  expect(await results(formulas, bonds.cells, { date1904: true })).toEqual([0, 0, 182])
})

it('ADDRESS keeps the offsets of relative R1C1 references', async () => {
  expect(await results(['=ADDRESS(-1,-2,4,FALSE)'], {})).toEqual(['R[-1]C[-2]'])
})

it('nested_arrays', async () => {
  const actual = await results(Object.keys(nested.cases), nested.cells)
  Object.entries(nested.cases).forEach(([formula, expected], i) => {
    expect.soft(actual[i], formula).toBe(expected)
  })
})

it('everyday_excel', async () => {
  const actual = await results(Object.keys(everyday.cases), everyday.cells)
  Object.entries(everyday.cases).forEach(([formula, expected], i) => {
    if (typeof expected === 'number' && typeof actual[i] === 'number')
      expect.soft(actual[i], formula).toBeCloseTo(expected, 10)
    else expect.soft(actual[i], formula).toBe(expected)
  })
})

it('east_asian_text', async () => {
  const { cells, cases }: Table = shared('east-asian-text')
  const actual = await results(Object.keys(cases), cells)
  expect(Object.fromEntries(Object.keys(cases).map((formula, i) => [formula, actual[i]]))).toEqual(
    cases,
  )
})

it("DATEVALUE and VALUE read a date in the region's words", async () => {
  const cells = { A1: '2024年5月1日', A2: '2024년 5월 1일' }
  const formulas = ['=DATEVALUE(A1)', '=VALUE("２０２４年５月")', '=DATEVALUE(A2)', '=VALUE("5月")']
  const expected = {
    CN: [45413, 45413, '#VALUE!', '#VALUE!'],
    JP: [45413, 45413, '#VALUE!', '#VALUE!'],
    KR: ['#VALUE!', '#VALUE!', 45413, '#VALUE!'],
    US: ['#VALUE!', '#VALUE!', '#VALUE!', '#VALUE!'],
  }
  try {
    for (const [region, values] of Object.entries(expected)) {
      useRegionFormats(region)
      expect(await results(formulas, cells), region).toEqual(values)
    }
    useRegionFormats('CN')
    expect(await results(['=DATEVALUE(A1)'], cells, { date1904: true })).toEqual([45413 - 1462])
  } finally {
    useRegionFormats('US')
  }
})

it('fixed_and_dollar', async () => {
  expect(await results(Object.keys(fixedDollar))).toEqual(Object.values(fixedDollar))
})

it('aggregates count comparisons and skip logical cells', async () => {
  expect(
    await results(
      [
        '=SUM(B2>5,5,A1)',
        '=AVERAGE(B2>5,5,A1)',
        '=MAX(B2>5,0)',
        '=MIN(B2>5,5,A2)',
        '=COUNT(B2>5,A1)',
        '=PRODUCT(B2<5,5,A1)',
      ],
      { B2: 6, A1: true, A2: false },
    ),
  ).toEqual([6, 3, 1, 1, 1, 0])
})

describe('TEXT', () => {
  it('TEXT formats with the grid formatter in the workbook epoch', async () => {
    // DateFormatTests.xlsx (1904), Tests!A2, A11, A17, A30, A43, A45: =TEXT(C, B)
    const cells = {
      C1: 17816.607951388887,
      C2: 36191.170208437499,
      B1: 'd-m-y',
      B2: 'hh:mm:ss a/p',
      B3: 'H:M:S.00 a/p',
      B4: 'd \\d\\a\\y\\s h',
    }
    expect(
      await results(
        ['=TEXT(C1,B1)', '=TEXT(C1,B2)', '=TEXT(C1,B3)', '=TEXT(C2,B2)', '=TEXT(C1,B4)'],
        cells,
        { date1904: true },
      ),
    ).toEqual(['11-10-52', '02:35:27 p', '2:35:27.00 p', '04:05:06 a', '11 days 14'])
  }, 30_000)
})

describe('WEEKNUM', () => {
  it('WEEKNUM with return type 21 is the ISO week', async () => {
    // forum-mso-de-104083.xlsx, Matrix Abgänge!D2, D988, D989: =WEEKNUM(A, 21)
    expect(
      await results(['=WEEKNUM(A1,21)', '=WEEKNUM(A2,21)', '=WEEKNUM(A3,21)', '=WEEKNUM(A3)'], {
        A1: 42009,
        A2: 42366,
        A3: 42373,
      }),
    ).toEqual([2, 53, 1, 2])
  }, 30_000)

  it('ISOWEEKNUM counts weekdays on the serial before March 1900, as Excel does', async () => {
    // bootstrap39.xlsx, Sheet1!A1: =ISOWEEKNUM(1); Excel's 1 January 1900 is a Sunday
    expect(await results(['=ISOWEEKNUM(1)', '=ISOWEEKNUM(2)', '=ISOWEEKNUM(61)'])).toEqual([
      52, 1, 9,
    ])
  }, 30_000)
})

describe('WORKDAY.INTL', () => {
  it('WORKDAY.INTL reads a start date given as a cell', async () => {
    // functions-excel-2010.xlsx, Sheet1!B75, B76, B78, B79
    const cells = { F44: 41709, G44: 41714, G45: 41733, G46: 41718, G47: 41640 }
    Object.assign(cells, { H3: 39448, H4: 39508, H5: 39751 })
    expect(
      await results(
        [
          '=WORKDAY.INTL(H3,H5,1,H4)',
          '=WORKDAY.INTL(F44,24)',
          '=WORKDAY.INTL(F44,24,13,G44:G47)',
          '=WORKDAY.INTL(F44,24,"0101010",G44:G47)',
        ],
        cells,
      ),
    ).toEqual([95099, 41743, 41740, 41754])
  }, 30_000)
})

// functions-excel-2010.xlsx, Sheet2: C1:F11 with row 6 hidden; C10, E10 and F10 are nested
// AGGREGATEs and C11, E11, F11 SUBTOTALs, which the options up to 3 skip.
const aggregateData: Record<string, unknown> = {
  C1: 15,
  D1: 8,
  E1: 15,
  C2: 77,
  D2: 65,
  E2: 77,
  C3: 30,
  D3: 60,
  E3: '=K3',
  K3: 30,
  C4: 28,
  D4: 63,
  E4: 28,
  C5: 31,
  D5: 53,
  E5: '=1/0',
  C6: 96,
  D6: 71,
  E6: 12,
  C7: 77,
  D7: 55,
  E7: 77,
  C8: 53,
  D8: 83,
  E8: 53,
  C9: 34,
  D9: -500,
  E9: 34,
  C10: '=AGGREGATE(1,4,D1:D11)',
  D10: 91,
  E10: '=AGGREGATE(1,4,D2:D11)',
  C11: '=SUBTOTAL(4,D1:D11)',
  D11: 89,
  E11: '=SUBTOTAL(4,D1:D11)',
}

describe('AGGREGATE', () => {
  it('AGGREGATE COUNTA skips error values when the option ignores them', async () => {
    // Sheet2!E20 and E24: =AGGREGATE(3, 2, E1:E11) and =AGGREGATE(3, 6, E1:E11)
    expect(
      await results(
        [
          '=AGGREGATE(3,2,E1:E11)',
          '=AGGREGATE(3,6,E1:E11)',
          '=AGGREGATE(3,0,E1:E11)',
          '=AGGREGATE(3,3,E1:E11)',
        ],
        aggregateData,
        { hiddenRows: [5] },
      ),
    ).toEqual([8, 10, 9, 7])
  }, 30_000)

  it('AGGREGATE skips hidden rows and nested subtotals as its option says', async () => {
    // Sheet2!C17, C19, D19, P17, R19
    expect(
      await results(
        [
          '=AGGREGATE(1,0,C1:C11)',
          '=AGGREGATE(1,1,C1:C11)',
          '=AGGREGATE(2,1,C1:C11)',
          '=AGGREGATE(14,0,C1:C11,2)',
          '=AGGREGATE(16,1,C1:C11,0.4)',
        ],
        aggregateData,
        { hiddenRows: [5] },
      ),
    ).toEqual([49, 43.125, 8, 77, 30.8])
  }, 30_000)
})

describe('CEILING.MATH, FLOOR.MATH and ISO.CEILING', () => {
  it('rounding reads the quotient to 15 significant digits', () => {
    // FloorCeilingMath.xlsx, CEILING,FALSE!S20 and FLOOR,FALSE!O20
    expect(roundToMultiple('ceiling', 0.1, 0.0999999999999996)).toBe(0.0999999999999996)
    expect(roundToMultiple('floor', -1.1, 0.0999999999999996)).toBe(-1.0999999999999956)
    // CEILING,TRUE!O20: mode 1 rounds a negative number away from zero
    expect(roundToMultiple('ceiling', -1.1, 0.0999999999999996, 1)).toBe(-1.0999999999999956)
    expect(roundToMultiple('ceiling', 1.0000000000001, 1)).toBe(2)
  })

  it('CEILING.MATH, FLOOR.MATH and ISO.CEILING match Excel', async () => {
    // ceiling-floor.xlsx, Sheet1!C34:D37; functions-excel-2010.xlsx, Sheet1!B10
    expect(
      await results(
        [
          '=CEILING.MATH(-23.5)',
          '=CEILING.MATH(-23.5,1,1)',
          '=FLOOR.MATH(-23.5)',
          '=FLOOR.MATH(-23.5,1,1)',
          '=ISO.CEILING(23.5)',
          '=ISO.CEILING(-23.5)',
          '=ISO.CEILING(23.5,0)',
          '=ISO.CEILING(-23.5,-1)',
          '=ISO.CEILING(2,2/15)',
          '=CEILING.MATH(0.1,A1,FALSE)',
        ],
        { A1: 0.0999999999999996 },
      ),
    ).toEqual([-23, -24, -24, -23, 24, -23, 0, -23, 2, 0.0999999999999996])
  }, 30_000)
})

describe('FORMULATEXT', () => {
  it('FORMULATEXT of a cell kept at its cached value answers the file formula', async () => {
    // SimpleSpillOperatorFixture.xlsx, SimpleSpillOperator!B1: =FORMULATEXT(B2), B2 an array master
    const kept = (sheetId: string, row: number, column: number) =>
      sheetId === 'Sheet1' && row === 1 && column === 1 ? '=SORT(A2:A5)' : undefined
    expect(
      await results(
        ['=FORMULATEXT(B2)', '=FORMULATEXT(C2)', '=FORMULATEXT(D2)'],
        {
          B2: 1,
          C2: 2,
          D2: '=C2+1',
        },
        { kept },
      ),
    ).toEqual(['=SORT(A2:A5)', '#N/A', '=C2+1'])
  }, 30_000)
})

describe('ROUND', () => {
  it('ROUND, ROUNDUP and ROUNDDOWN read the number to 15 significant digits', async () => {
    // functions-excel-2010.xlsx, Sheet2!L44: =ROUND(L22,12)=ROUND(L33,12) is TRUE in Excel
    const cells = { A1: 939.0138241923368, A2: 939.01382419233744, A3: 701.2085950413224 }
    expect(
      await results(
        [
          '=ROUND(A1,12)=ROUND(A2,12)',
          '=ROUND(A3,12)',
          '=ROUND(2.675,2)',
          '=ROUND(-2.5,0)',
          '=ROUND(1234.5678,-2)',
          '=ROUND(1.005,2)',
          '=ROUNDUP(0.1+0.2,15)',
          '=ROUNDUP(-1.0000001,0)',
          '=ROUNDDOWN(0.29*100,0)',
          '=ROUNDDOWN(-1.99,1)',
          '=ROUND(1E+300,2)',
          '=ROUND(0,3)',
        ],
        cells,
      ),
    ).toEqual([true, 701.208595041322, 2.68, -3, 1200, 1.01, 0.3, -2, 29, -1.9, 1e300, 0])
  }, 30_000)
})

describe('sample variance', () => {
  it('a sample variance or deviation of fewer than two numbers is #DIV/0!', async () => {
    // StDevAndVar.xlsx, STDEVandVAR!D17: =VAR.S($I$3), I3 a text cell
    expect(
      await results(
        [
          '=VAR.S(A1)',
          '=VAR(A1)',
          '=STDEV.S(A1)',
          '=STDEV(A1:A2)',
          '=VAR.S(B1)',
          '=VAR.S(B1:B2)',
          '=STDEV.S(B1,A1)',
          '=VAR.S(B1:B3)',
        ],
        { A1: 'abc', A2: true, B1: 5, B2: 7, B3: 'x' },
      ),
    ).toEqual(['#DIV/0!', '#DIV/0!', '#DIV/0!', '#DIV/0!', '#DIV/0!', 2, '#DIV/0!', 2])
  }, 30_000)
})

describe('references past the grid', () => {
  it('a reference past the sheet grid reads an empty cell', async () => {
    // formula.issue.xlsx, Sheet1!J14 names Q22 past its last used column
    expect(
      await results(['=AB1+1', '=A500+1', '=ISBLANK(AZ9)', '=IF(OR(Q900="",Q900="US"),"US","x")']),
    ).toEqual([1, 1, true, 'US'])
  }, 30_000)
})

// 54436.xlsx: a PivotTable at A8:B11 over Sheet1!A1:C6 (Category, Question, Score)
const PIVOT_TABLE =
  '<pivotTableDefinition xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" name="PivotTable2" cacheId="30" dataCaption="Values" outline="1" outlineData="1"><location ref="A8:B11" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/><pivotFields count="3"><pivotField axis="axisRow" showAll="0"><items count="3"><item x="0"/><item x="1"/><item t="default"/></items></pivotField><pivotField showAll="0"/><pivotField dataField="1" showAll="0"/></pivotFields><rowFields count="1"><field x="0"/></rowFields><rowItems count="3"><i><x/></i><i><x v="1"/></i><i t="grand"><x/></i></rowItems><colItems count="1"><i/></colItems><dataFields count="1"><dataField name="Sum of Score" fld="2" baseField="0" baseItem="0"/></dataFields></pivotTableDefinition>'
const PIVOT_CACHE =
  '<pivotCacheDefinition xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" recordCount="5"><cacheSource type="worksheet"><worksheetSource ref="A1:C6" sheet="Sheet1"/></cacheSource><cacheFields count="3"><cacheField name="Category" numFmtId="0"><sharedItems count="2"><s v="Category 1"/><s v="Category 2"/></sharedItems></cacheField><cacheField name="Question" numFmtId="0"><sharedItems/></cacheField><cacheField name="Score" numFmtId="0"><sharedItems containsNumber="1" minValue="1" maxValue="5"/></cacheField></cacheFields></pivotCacheDefinition>'

describe('GETPIVOTDATA', () => {
  it('GETPIVOTDATA reads the PivotTable value for the data field and items', async () => {
    const pivots = [parsePivotDefinition(PIVOT_TABLE, PIVOT_CACHE)]
    const output = {
      A8: 'Row Labels',
      B8: 'Sum of Score',
      A9: 'Category 1',
      B9: 3,
      A10: 'Category 2',
      B10: 12,
      A11: 'Grand Total',
      B11: 15,
    }
    // Sheet1!A14: =GETPIVOTDATA("Sum of Score",A8, "Category", "Category 1") caches 3
    expect(
      await results(
        [
          '=GETPIVOTDATA("Sum of Score",A8, "Category", "Category 1")',
          '=GETPIVOTDATA("Score",B10,"category","CATEGORY 2")',
          '=GETPIVOTDATA("Sum of Score",A8)',
          '=GETPIVOTDATA("Sum of Score",A8,"Category","Category 3")',
          '=GETPIVOTDATA("Sum of Score",D1)',
        ],
        output,
        { pivots },
      ),
    ).toEqual([3, 12, 15, '#REF!', '#REF!'])
  }, 30_000)
})

describe('INFO', () => {
  it('INFO answers the types that mean something offline', async () => {
    // issue.3658.xlsx, Sheet1!A4: =INFO("SYSTEM") caches pcdos
    const answers = await results(
      [
        '=INFO("system")',
        '=INFO("RELEASE")',
        '=INFO("recalc")',
        '=INFO("directory")',
        '=INFO("numfile")',
        '=INFO("osversion")',
        '=INFO("nonsense")',
      ],
      {},
      { path: '/home/user/books/Budget.xlsx' },
    )
    expect(['pcdos', 'mac']).toContain(answers[0])
    expect(answers.slice(1)).toEqual([
      '16.0',
      'Automatic',
      '/home/user/books/',
      1,
      '#N/A',
      '#VALUE!',
    ])
  }, 30_000)
})

describe('outside-source functions', () => {
  it('CUBE functions, WEBSERVICE and RTD answer the error Excel gives for a missing source', async () => {
    expect(
      await results([
        '=CUBEVALUE("conn","[Measures].[x]")',
        '=CUBEMEMBER("conn","[a]")',
        '=WEBSERVICE("https://example.com")',
        '=RTD("prog.id",,"topic")',
      ]),
    ).toEqual(['#N/A', '#N/A', '#VALUE!', '#N/A'])
  }, 30_000)
})

describe('GROUPBY', () => {
  it('GROUPBY orders its keys as Sort does', () => {
    expect(groupBy([['item 10'], ['item 2']], [[1], [2]], 'SUM', { totalDepth: 0 })).toEqual([
      ['item 2', 2],
      ['item 10', 1],
    ])
  })

  it('GROUPBY groups the rows, totals them and reads the function by name', async () => {
    // excel-groupby-one.xlsx, 'Basic formula'!E3: =GROUPBY(B2:B32, C2:C32, _xleta.SUM) over a
    // header row, as stored in the file
    const cells: Record<string, unknown> = {
      B2: 'Project type',
      C2: 'Revenue',
      B3: 'Design',
      C3: 60000,
      B4: 'Marketing',
      C4: 20000,
      B5: 'Design',
      C5: 445000,
      B6: 'Build',
      C6: 1000,
      // the spilled cells live in the engine's runtime data, so each is read through INDEX
      ...Object.fromEntries(
        [1, 2, 3, 4].flatMap((row) => [
          [`E${row}`, `=INDEX(GROUPBY(B2:B6, C2:C6, _xleta.SUM),${row},1)`],
          [`F${row}`, `=INDEX(GROUPBY(B2:B6, C2:C6, _xleta.SUM),${row},2)`],
        ]),
      ),
    }
    const book = await computeWorkbook({ Sheet1: { cells } }, (runtime) => [
      installExtraFunctions(runtime, { path: () => null, pivots: () => [] }),
    ])
    try {
      const rows = [1, 2, 3, 4].map((row) => [
        book.value('Sheet1', `E${row}`),
        book.value('Sheet1', `F${row}`),
      ])
      expect(rows).toEqual([
        ['Build', 1000],
        ['Design', 505000],
        ['Marketing', 20000],
        ['Total', 526000],
      ])
    } finally {
      book.dispose()
    }
  }, 30_000)

  it('groupBy sorts descending, shows headers and leaves out the total on request', () => {
    const keys = [['Type'], ['b'], ['a'], ['b']]
    const values = [['Amount'], [1], [2], [3]]
    expect(groupBy(keys, values, 'SUM', { headers: 3, totalDepth: 0, sortOrder: -1 })).toEqual([
      ['Type', 'Amount'],
      ['b', 4],
      ['a', 2],
    ])
    expect(groupBy(keys, values, 'COUNT', { headers: 1 })).toEqual([
      ['a', 1],
      ['b', 2],
      ['Total', 3],
    ])
    expect(groupBy(keys, values, 'NOSUCH')).toBe('#VALUE!')
  })
})

// docs/spec/editors/spreadsheet.md, Formula functions the headless engine adds: the editor gives
// the same values as the headless engine (packages/xlsx-wasm/vendor/ironcalc_base).
describe('functions the headless engine adds', () => {
  it('the editor computes LET, HYPERLINK, FORECAST.LINEAR, SUMPRODUCT and XIRR over array constants', async () => {
    const cells = { A1: 'a', A2: 'b', A3: 'a', B1: 1, B2: 2, B3: 3, C1: 4, C2: 5, C3: 6 }
    expect(
      await results(
        [
          '=LET(x,2,rate,B2,x*rate+3)',
          // a HYPERLINK cell holds a link, not a plain value: its text is read through LEN
          '=LEN(HYPERLINK("https://example.com","Example"))',
          '=FORECAST.LINEAR(4,C1:C3,B1:B3)',
          '=SUMPRODUCT((A1:A3="a")*C1:C3)',
          '=SUMPRODUCT(--(B1:B3>1))',
          '=ROUND(XIRR({-100,110},{45658,46023}),6)',
        ],
        cells,
      ),
    ).toEqual([7, 7, 7, 10, 2, 0.1])
  }, 30_000)

  it('REGEXTEST matches with optional case, refuses bad patterns and answers per cell', async () => {
    expect(
      await results(
        [
          '=REGEXTEST("abc","^a")',
          '=REGEXTEST("ABC","^a")',
          '=REGEXTEST("ABC","^a",1)',
          '=REGEXTEST("abc","(")',
          '=REGEXTEST("abc","a",2)',
          '=REGEXTEST(B1,"^[0-9]+$")',
          '=INDEX(REGEXTEST(A1:A2,"^a"),2,1)',
          '=INDEX(REGEXTEST({"ab";"cd"},{"^a";"^c"}),2,1)',
          '=INDEX(REGEXTEST({"ab";"AB"},"^a",{0;1}),2,1)',
          '=REGEXTEST("a","A","0x1")',
        ],
        { A1: 'ab', A2: 'cd', B1: 42 },
      ),
    ).toEqual([true, false, true, '#VALUE!', '#VALUE!', true, false, true, true, '#VALUE!'])
  }, 30_000)

  it('regexTest matches with optional case and refuses patterns outside the shared subset', () => {
    expect(regexTest('abc', 'b')).toBe(true)
    expect(regexTest('abc', '^B')).toBe(false)
    expect(regexTest('Bcd', '^b', 1)).toBe(true)
    expect(regexTest('abc', '(')).toBe('refused')
    expect(regexTest('abc', 'a', 2)).toBeNull()
    // catastrophic backtracking is refused before it runs, and fast
    const start = performance.now()
    expect(regexTest(`${'a'.repeat(40)}!`, '(a+)+$')).toBe('refused')
    expect(regexTest('a'.repeat(30_000), '^(a|aa)*$')).toBe('refused')
    expect(regexTest('a'.repeat(30_000), '.*.*.*x')).toBe('refused')
    // Hang guard: refusing takes milliseconds; backtracking through these runs for minutes
    expect(performance.now() - start).toBeLessThan(5000)
  })

  it('regexTest reads \\v as PCRE2 does and refuses $ before a final line feed', () => {
    expect(regexTest('a\nb', 'a\\vb')).toBe(true)
    expect(regexTest('a\u000bb', 'a\\vb')).toBe(true)
    expect(regexTest('a\rb', '^a[\\v]b$')).toBe(true)
    expect(regexTest('a b', 'a\\vb')).toBe(false)
    // PCRE2's `$` also matches before a final line feed; the engines do not, so they refuse
    expect(regexTest('ab\n', 'b$')).toBe('refused')
    expect(regexTest('ab\n', '[$]')).toBe(false)
  })

  it('checking a pattern of many counted atoms takes linear time', () => {
    const pattern = 'a{1}'.repeat(20_000)
    const start = performance.now()
    // V8 refuses to compile a pattern this long: refused, never thrown
    expect(regexTest('a'.repeat(20_000), pattern)).toBe('refused')
    expect(regexTest('a'.repeat(200), 'a{1}'.repeat(200))).toBe(true)
    expect(regexTest('aa', 'a{2}')).toBe(true)
    // 1,000 characters at most, in both engines (regex_subset.rs MAX_PATTERN)
    expect(regexTest('a'.repeat(1000), 'a'.repeat(1000))).toBe(true)
    expect(regexTest('a'.repeat(1001), 'a'.repeat(1001))).toBe('refused')
    // Hang guard: the linear check takes milliseconds on a busy machine, a quadratic one seconds
    expect(performance.now() - start).toBeLessThan(500)
  })

  it('the elements of one REGEXTEST call share one cost budget', () => {
    const text = 'a'.repeat(900)
    // 901 × 1001 steps each: under the per-text cap, 55 of them within one call's budget
    const budget = regexBudget()
    const answers = Array.from({ length: 80 }, () => regexTest(text, 'a{0,1000}b', 0, budget))
    expect(answers.slice(0, 55)).toEqual(Array(55).fill(false))
    expect(answers.slice(55)).toEqual(Array(25).fill('refused'))
    // separate calls each have their own
    expect(regexTest(text, 'a{0,1000}b')).toBe(false)
  })

  it('reading a text and a pattern spends the budget too, refused or not', () => {
    const long = 'x'.repeat(100_000)
    const budget = regexBudget()
    // a pattern outside the subset: refused, but its reading is paid for
    expect(regexTest('a', `${long}(?=a)`, 0, budget)).toBe('refused')
    expect(budget.left).toBeLessThanOrEqual(5e7 - 100_000)
    // once the budget is spent, nothing more is read
    budget.left = 10
    expect(regexTest('a', long, 0, budget)).toBe('refused')
    expect(budget.left).toBe(10)
  })

  it('REGEXTEST reads a reference size before building its values', async () => {
    expect(
      await results(
        [
          '=ERROR.TYPE(REGEXTEST(A1:XFD1048576,"a"))',
          '=ERROR.TYPE(REGEXTEST(A:A,"a"))',
          '=ERROR.TYPE(REGEXTEST("a",A:A))',
          // a whole row or column is refused, as a range is headless: the editor's sheet is
          // narrower than Excel's 16,384 columns, so its result would have another width
          '=ERROR.TYPE(REGEXTEST(9:9,"a"))',
          '=ISERROR(COLUMNS(REGEXTEST(9:9,"a")))',
          '=ERROR.TYPE(REGEXTEST(A$1:A$1048576,"a"))',
        ],
        { A1: 'ab', A9: 'ab' },
      ),
    ).toEqual([3, 3, 3, 3, true, 3])
  }, 60_000)

  it('REGEXTEST refuses a result grid too big before building it; HYPERLINK keeps its friendly name type; MIRR at -100 %', async () => {
    expect(
      await results(
        [
          '=ERROR.TYPE(REGEXTEST(A1:A500,B1:SF1))',
          '=ISNUMBER(HYPERLINK("https://example.com",42))',
          '=HYPERLINK("https://example.com",42)+1',
          '=ISLOGICAL(HYPERLINK("https://example.com",TRUE))',
          '=ISTEXT(HYPERLINK("https://example.com","x"))',
          '=MIRR({-100,110},0,-1)',
          '=MIRR({-100,110},-1,0)',
        ],
        { A1: 'ab' },
      ),
    ).toEqual([3, true, 43, true, true, '#DIV/0!', '#DIV/0!'])
  }, 60_000)

  it('MIRR at -100 % is #DIV/0! inside an array result too', async () => {
    const got = await results([
      '=ERROR.TYPE(INDEX(MIRR({-100,110},{-1,0},0),1,1))',
      '=ISNUMBER(INDEX(MIRR({-100,110},{-1,0},0),1,2))',
    ])
    expect(got).toEqual([2, true])
  }, 60_000)

  it('a blank cell equals FALSE, as in the headless engine', async () => {
    // (`=FALSE=A9`, the logical first, still differs in Univer: an open item)
    expect(
      await results(['=A9=FALSE', '=A9=TRUE', '=A9<>FALSE', '=SUMPRODUCT(--(A3:A4=FALSE))']),
    ).toEqual([true, false, false, 2])
  }, 30_000)

  // The same table runs through the headless engine (test_gladoffice_functions.rs,
  // regextest_case_table_matches_the_editor), so both engines give the same results.
  it('REGEXTEST gives the case table results both engines share', async () => {
    const quote = (text: string) => `"${text.replaceAll('"', '""')}"`
    const formulas = REGEXTEST_CASES.map((entry) => {
      const text = entry.textFormula ?? quote(entry.text ?? '')
      const mode =
        entry.case === undefined
          ? ''
          : `,${typeof entry.case === 'string' ? quote(entry.case) : entry.case}`
      return `=REGEXTEST(${text},${quote(entry.pattern)}${mode})`
    })
    const expected = REGEXTEST_CASES.map((entry) =>
      entry.expect === 'refused' ? '#VALUE!' : entry.expect,
    )
    const got = await results(formulas)
    const wrong = REGEXTEST_CASES.flatMap((entry, index) =>
      got[index] === expected[index] ? [] : [`${JSON.stringify(entry)} gave ${String(got[index])}`],
    )
    expect(wrong).toEqual([])
  }, 30_000)

  it('Insert Function lists REGEXTEST from the fallback catalog', () => {
    const fallback = FALLBACK_CATALOG.map((spec) => ({
      name: spec.name,
      category: spec.category,
      syntax: spec.syntax,
      abstract: spec.descKey,
      description: spec.descKey,
    }))
    const regex = buildFunctionCatalog([], fallback).find((spec) => spec.name === 'REGEXTEST')
    expect(regex).toMatchObject({
      category: 'Text',
      syntax: 'REGEXTEST(text, pattern, [case_sensitivity])',
    })
  })
})

it('criteria and lookups distinguish a deleted range from an error in a cell', async () => {
  const deleted = [
    '=SUMIF(#REF!,">1")',
    '=SUMIFS(A1:A2,#REF!,">1")',
    '=COUNTIF(#REF!,">1")',
    '=COUNTIFS(A1:A2,2,#REF!,">1")',
    '=AVERAGEIF(#REF!,">1")',
    '=AVERAGEIFS(#REF!,A1:A2,2)',
    '=VLOOKUP(2,#REF!,1,FALSE)',
    '=INDEX(#REF!,1)',
    '=MATCH(2,#REF!,0)',
  ]
  expect(
    await results(
      [...deleted, '=COUNTIF(A1:A2,2)', '=INDEX(A1:A2,2)', '=IFERROR(SUMIF(#REF!,2),7)'],
      { A1: '=#REF!', A2: 2 },
    ),
  ).toEqual([...deleted.map(() => '#REF!'), 1, 2, 7])
})

it('INTL workdays default an empty weekend before holidays', async () => {
  expect(
    await results(
      [
        '=WORKDAY.INTL(A1,24,,G44:G47)',
        '=NETWORKDAYS.INTL(42430,42438,,D2:D5)',
        '=WORKDAY.INTL(A1,24,0)',
      ],
      { A1: 41709, G44: 41714, G45: 41733, G46: 41718, G47: 41640, D4: 42437 },
    ),
  ).toEqual([41745, 6, '#NUM!'])
})

it('chi-square and normal tails keep small Excel probabilities', async () => {
  const values = await results(
    [
      '=CHISQ.TEST(F2:F10,G2:G10)',
      '=CHISQ.DIST.RT(100,2)',
      '=NORM.S.DIST(4/3,1)',
      '=NORM.S.DIST(-10,TRUE)',
      '=NORM.DIST(-19,1,2,TRUE)',
      '=Z.TEST({9,11},0,SQRT(2))',
      '=LOGNORM.DIST(1,10,1,TRUE)',
      '=NORMSDIST(-10)',
      '=CHIDIST(1,2)',
      '=F.DIST.RT(1E20,2,2)',
      '=T.DIST.RT(1E20,1)',
    ],
    {
      F2: 2,
      F3: 1.5,
      F4: 2,
      F5: 2 / 15,
      F6: 4 / 3,
      F7: 2,
      F8: 2,
      F9: 4,
      F10: 2,
      G2: 44,
      G3: 4 / 3,
      G4: 5,
      G5: 1,
      G6: 2,
      G7: 6,
      G8: 6.6,
      G9: 8,
      G10: 1,
    },
  )
  const tail = 7.619853024160525e-24
  const expected = [
    1.8744045912597986e-8,
    Math.exp(-50),
    0.9087887802741321,
    tail,
    tail,
    tail,
    tail,
    tail,
    Math.exp(-0.5),
    1e-20,
    1e-20 / Math.PI,
  ]
  expected.forEach((value, i) =>
    expect.soft(Math.abs(Number(values[i]) / value - 1), String(values[i])).toBeLessThan(1.5e-14),
  )
})
