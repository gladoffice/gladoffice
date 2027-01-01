// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Every function the engine offers, and the ways to combine them, computed by the app, from the file
// and typed, and by plain Univer. A difference is one listed here, and the values Univer has wrong
// were worked out by hand (docs/spec/editors/spreadsheet.md, Held values).
import { ALL_IMPLEMENTED_FUNCTIONS, AstTreeBuilder } from '@univerjs/engine-formula'
import { IDescriptionService } from '@univerjs/sheets-formula'
import { afterEach, expect, it, vi } from 'vitest'
import { installFormulaGuard } from '../src/renderer/formula-guard'
import { isHeld } from '../src/renderer/held-cells'
import type { UniverRuntime } from '../src/renderer/univer-state'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { computeWorkbook } from './helpers/univer-formulas'

afterEach(async () => {
  await closeWorkbooks()
  vi.restoreAllMocks()
})

// B2 of Ledger is 500 and of Stock 50 when these are compared
const lines = (text: string) => text.trim().split(/\n\s*/)

/** Computed, and as plain Univer does. */
const SAME = lines(`
  SUMPRODUCT(B2:B5*C2:C5)
  SUMPRODUCT((A2:A5="c")*B2:B5)
  SUMPRODUCT(LEN(A2:A5))
  SUMPRODUCT(1/COUNTIF(A2:A5,A2:A5))
  SUMPRODUCT(--(B2:B5>150),C2:C5)
  SUMPRODUCT(Items[Cost],Items['# Left])
  INDEX(B2:B5,MATCH("a",A2:A5,0))
  INDEX(B2:B5,2)*2
  SUM(OFFSET(B2,0,0,4,1))
  SUM(INDEX(B2:C5,0,1))
  SUM(LARGE(B2:B5,{1,2}))
  SUM({1,2,3}*2)
  SUM(B2:B5)/COUNT(B2:B5)
  SUM(B2:B5)+Stock!B2
  SUM(Stock!B2:B4,Ledger!B2)
  SUM(B:B)
  SUM(UNIQUE(B2:B5))
  SUM(SEQUENCE(4)*B2)
  SUM(FILTER(B2:B5,C2:C5))
  SUM(COUNTIF(A2:A5,{"a","b"}))
  Rates!A1*B2
  Loaded*B2
  SUM(Costs)
  Double+1
  IF(B2>300,SUM(B2:B5),AVERAGE(B2:B5))
  IF(COUNTIF(B2:B5,B2)>1,"dup","one")
  SUM(VLOOKUP("a",A2:B5,2,FALSE),1)
  IFERROR(VLOOKUP(A2,A2:B5,2,FALSE),"")
  ISNUMBER(MATCH(A2,A2:A5,0))
  AND(COUNTIF(A2:A5,"c")>0,B2>1)
  IFS(B2>450,"big",TRUE,"small")
  SWITCH(B2,400,"a",500,"b","c")
  SUBTOTAL(9,B2:B5)
  AGGREGATE(14,6,B2:B5/(A2:A5="c"),1)
  SUMIFS(B2:B5,B2:B5,">"&B3)
  COUNTIFS(B2:B5,">150",A2:A5,"<>c")
  XLOOKUP("a",A2:A5,B2:B5)
  HLOOKUP("Amount",A1:C5,2,FALSE)
  LOOKUP(2,1/(A2:A5="a"),B2:B5)
  B2^2+B2%-(-B2)
  B2&"x"&TEXT(B2,"0.00")
  -B2^2
  2^3^2
  "a"="A"
  SUM(F1:F3)
  RANK(B2,B2:B5)
`)

/** Computed, where plain Univer is wrong: by hand. */
const BY_HAND: Record<string, number | string | boolean> = {
  'SUM((B2:B3,B5))': 800,
  // G1:G4 is a sort of B2:B5, which plain Univer blocks by the results of the file
  'SUM(G1:G4)': 1100,
  'SUM(2:2)': 2585,
  'SUM(Costs)-TaxRate': 59.75,
  'LET(x,Items[Cost],SUM(x))': 60,
  'LET(x,B2:B5,SUM(x))': 1100,
  'LET(items,B2:B5,SUM(items))': 1100,
  'LET(x,B2,y,x*2,x+y)': 1500,
  'LET(x,A2,y,x&"1",y&x)': 'c1c',
  'LET(x,B2,SUM(x*2,1))': 1001,
  'LET(taxrate,2,B2*taxrate)': 1000,
  'LET(TaxRate,2,B2*TaxRate)': 1000,
  'LET(\nx,B2,\n y , x*2,\nx+y)': 1500,
  'LET(x,\nB2:B5, SUM( x ) )': 1100,
  'LET(x, B2, LET( y,\n x+1, LET(z,y+x, z*2)))': 2002,
  'LET(x,LET(y,B2,y+1),x*2)+LET(y,B3,y)': 1102,
  'LET(x,B2,y,LET(z,x+1,z*x),y-x)': 250000,
  'LET(cost,Items[Cost],SUM(cost))': 60,
  'LET(x,B2,LET(y,x+1,y*2))': 1002,
  'VLOOKUP("y",Items,2,FALSE)': 4,
  'ROWS(Items)': 3,
  'SUM(B2:INDEX(B:B,5))': 1100,
  'SUM(INDEX(B:B,2):INDEX(B:B,3))': 600,
  'SUM(B2:OFFSET(B2,3,0))': 1100,
  'SUM(Ledger!B2:Ledger!B5)': 1100,
  'B2*-"3"': -1500,
  '--TRUE+B2': 501,
  'SUM(-{1,2},B2)': 497,
  'FORMULATEXT(C2)': '=B2*TaxRate',
  'ISFORMULA(C2)': true,
}

/** Held in a file, with what the grid computes of the same typed: what Excel shows of the file's is
 *  another value, or may be. */
const HELD: Record<string, number | string | boolean> = {
  // through a whole range, where Excel takes one cell of it
  'SUM(B2:B5*2)': 2200,
  'SUM(Price*2)': 2200,
  'SUM(Items[Cost]*2)': 120,
  'SUM(IF(B2:B5>150,B2:B5))': 1000,
  'SUM(-B2:B5)': -1100,
  'SUM(LEN(A2:A5))': 4,
  'SUM(1,2,3,4,5,6,7,8,9,10,B2:B5*2)': 2255,
  'SUM(INDEX(B2:B5,2)*2)': 200,
  'SUMPRODUCT(IF(A2:A5="c",B2:B5,0))': 500,
  'MAX(ABS(B2:B5))': 500,
  'AND(B2:B5>50)': true,
  'COUNT(1/(B2:B5>150))': 3,
  'CONCAT(A2:A5&"-")': 'c-a-d-b-',
  'SUM(COUNTIF(A2:A5,A2:A5))': 4,
  'SUM(SUMIF(A2:A5,A2:A3,B2:B5))': 600,
  'SUM(VLOOKUP(A2:A3,A2:B5,2,FALSE))': 600,
  'INDEX(B2:B5,MATCH(1,(A2:A5="a")*(B2:B5=100),0))': 100,
  'LET(x,B2:B5,SUM(x*2))': 2200,
  'LET(x,B2:B5,y,x*2,SUM(y))': 2200,
  // the first of the results, not the one in the own row, and ranges of different rows
  'TREND(B2:B5)': 380,
  'ROW(B2:B5)': 2,
  'TRANSPOSE(B2:B5)': 500,
  'B2:B5-C3:C6': 475,
  'B2:B5=B3:B6': false,
  // more or fewer cells after a sheet came
  'SUM(Rates:Stock!B2)': 50,
  "SUM('Rates:Stock'!B2)": 50,
  // any LAMBDA, any INDIRECT
  'SUM(INDIRECT("B2:B5"))': 1100,
  'LAMBDA(taxrate,taxrate+1)(B2)': 501,
  'REDUCE(0,B2:B5,LAMBDA(a,v,a+v))': 1100,
  'LET(x,B2,\nREDUCE(x,B3:B5,\nLAMBDA(a,v,a+v+x)))': '0',
  // the engine is wrong, or was not looked at any closer
  'LET(x,B2,REDUCE(x,B3:B5,LAMBDA(a,v,a+v+x)))': '0',
  'LET(x,B2,LET(x,x+1,x*2))': '#VALUE!',
  'LET(Price,B2,Price*10)': '#VALUE!',
  'LET(f,LAMBDA(v,v*2),f(B2))': '#NAME?',
  'SUM(MAP(B2:B5,LAMBDA(v,v+1)))': 1104,
  'SUM(Stock!B:Stock!B)': '#REF!',
  'SUM(INDEX(Stock!B:B,2):B4)': 60,
  'SUM(G1#)': '#VALUE!',
  '@B2:B5': '#VALUE!',
  XFE1: '#NAME?',
}

/** Without an example, another value each time, or text beyond Latin, which jsdom cannot measure. */
const LEFT_OUT =
  /^(?:ASC|BAHTTEXT|DBCS|NUMBERSTRING|BYCOL|BYROW|LAMBDA|LET|MAKEARRAY|MAP|REDUCE|SCAN|NOW|TODAY|RAND|RANDARRAY|RANDBETWEEN|COMPARE|DIVIDED|MINUS|MULTIPLY|PLUS|CUBE)$/

/** The functions whose example is held in a file. */
const HELD_FUNCTIONS =
  'ARRAYTOTEXT ARRAY_CONSTRAIN CHISQ.TEST CHITEST CHOOSECOLS CHOOSEROWS DOLLAR DPRODUCT DROP DSTDEV DSTDEVP DVAR DVARP F.TEST FILTER FLATTEN FORECAST FORECAST.LINEAR FORMULATEXT FREQUENCY FTEST FVSCHEDULE GROWTH HSTACK INDIRECT ISEVEN ISODD LINEST LOGEST MARGINOFERROR MDETERM MINVERSE MIRR MMULT MODE.MULT MUNIT PERCENTRANK.EXC PERCENTRANK.INC PROB SERIESSUM T.TEST TAKE TEXTSPLIT TOCOL TOROW TRANSPOSE TREND TTEST VSTACK WRAPCOLS WRAPROWS Z.TEST ZTEST'

type Value = number | string | boolean | null
const xml = (formula: string) =>
  formula
    .replace(
      /\b(?:LET|LAMBDA|MAP|REDUCE|SCAN|UNIQUE|SEQUENCE|XLOOKUP|CONCAT|IFS|SWITCH)\(/g,
      '_xlfn.$&',
    )
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
/** Plain Univer has neither tables nor names here. */
const forPlain = (formula: string) =>
  formula
    .replace(/Items\[Cost\]|Costs/g, 'Stock!$B$2:$B$4')
    .replace("Items['# Left]", 'Stock!$C$2:$C$4')
    .replace('Loaded', '(Rates!$A$1+1)')
    .replace('Double', '($B$2*2)')
const known = (cell: unknown): Value => {
  const { v, t } = (cell ?? {}) as { v?: Value; t?: number }
  const value = v ?? null
  if (t === 3) return !!value
  return typeof value === 'number' ? Number(value.toPrecision(8)) : value
}

/** The value of each formula from the file (`held` if it is), typed, and in plain Univer. */
async function compute(formulas: string[]) {
  const parse = vi.spyOn(AstTreeBuilder.prototype, 'parse').mockClear()
  // room for what the results of a formula fill
  const row = (at: number) => 60 + at * 10
  const inFile = formulas.map((f, at) => [`N${row(at)}`, { f: xml(f), v: 'FILE' }])
  const names = { Price: 'Ledger!$B$2:$B$5', Double: 'Ledger!$B$2*2' }
  const b = await liveWorkbook(trickyBook(Object.fromEntries(inFile), names))
  b.sheet('Ledger').getRange('B2').setValue(500)
  b.sheet('Stock').getRange('B2').setValue(50)
  await b.settle()
  const sheet = b.sheet('Ledger')
  const read = (column: number) =>
    formulas.map((_, at) => {
      const cell = sheet.getSheet().getCellRaw(row(at) - 1, column)
      return isHeld(cell) ? 'held' : known(cell)
    })
  const file = read(13)
  formulas.forEach((f, at) => sheet.getRange(`U${row(at)}`).setValue({ f: `=${f}` }))
  await b.settle(2_000)
  const typed = read(20)
  // a tree is changed when it is parsed: the app parses none twice, unlike plain Univer
  const trees = parse.mock.calls.map(([tree]) => tree)
  expect(trees.length).toBeGreaterThan(formulas.length)
  expect(trees.length - new Set(trees).size).toBe(0)
  const cells = (name: string) => {
    const found: Record<string, unknown> = {}
    const matrix = b.sheet(name).getSheet().getCellMatrix()
    matrix.forValue((r, c, cell) => {
      if (r < 20 && cell?.v !== undefined && cell.v !== null)
        found[`${String.fromCharCode(65 + c)}${r + 1}`] = cell.t === 3 ? !!cell.v : cell.v
    })
    return { cells: found }
  }
  const ledger = cells('Ledger')
  formulas.forEach((f, at) => (ledger.cells[`U${row(at)}`] = `=${forPlain(f)}`))
  const plain = await computeWorkbook(
    { Ledger: ledger, Rates: cells('Rates'), Stock: cells('Stock') },
    // one that throws would end them all
    (runtime) => {
      installFormulaGuard(runtime, { current: null })
      return []
    },
  )
  const theirs = formulas.map((_, at) => known({ v: plain.value('Ledger', `U${row(at)}`) }))
  plain.dispose()
  return formulas.map((formula, at) => ({
    formula,
    file: file[at],
    typed: typed[at],
    plain: theirs[at],
  }))
}

it('formulas have the values of plain Univer, or those worked out by hand, or are held', async () => {
  const [right, held] = [Object.keys(BY_HAND), Object.keys(HELD)]
  const results = await compute([...SAME, ...right, ...held])
  expect(results.filter(({ formula }) => formula in HELD || formula in BY_HAND)).toEqual(
    [...right, ...held].map((formula) => ({
      formula,
      file: formula in HELD ? 'held' : BY_HAND[formula],
      typed: HELD[formula] ?? BY_HAND[formula],
      plain: expect.anything(),
    })),
  )
  const same = results.filter(({ formula }) => SAME.includes(formula))
  expect(same).toEqual(same.map((of) => ({ ...of, file: of.plain, typed: of.plain })))
  expect(same.filter(({ plain }) => plain === null || /^#/.test(String(plain)))).toEqual([])
}, 300_000)

it('every function has the value of plain Univer for the example of its description', async () => {
  let runtime!: UniverRuntime
  const engine = await computeWorkbook({ S: { cells: {} } }, (of) => {
    runtime = of
    return []
  })
  const described = runtime.univer.__getInjector().get(IDescriptionService)
  const names = (ALL_IMPLEMENTED_FUNCTIONS as unknown as [unknown, string][]).map(
    ([, name]) => name,
  )
  const examples = names
    .filter((name) => !LEFT_OUT.test(name))
    .map((name) => {
      const parameters = described.getFunctionInfo(name)!.functionParameter
      const needed = parameters.filter(({ require }) => require)
      return `${name}(${needed.map(({ example }) => example.replace('’', "'")).join(',')})`
    })
  engine.dispose()
  // all in one book would be too long for one that is loaded whole
  const half = examples.length >> 1
  const results = await compute(examples.slice(0, half))
  results.push(...(await compute(examples.slice(half))))
  const nameOf = (formula: string) => /^[^(]+/.exec(formula)![0]
  // plain Univer says 0 for the logarithmic normal distribution so far down, and ends DOLLAR
  // with a space; it leaves an empty cell among results empty, where Excel has 0
  const precise = results.filter(({ typed, plain }) => typed !== plain)
  expect(precise.map(({ formula, file, typed }) => [nameOf(formula), file, typed])).toEqual([
    ['LOGNORMDIST', 2.044067e-129, 2.044067e-129],
    ['SORTBY', '#SPILL!', 0],
    ['LOGNORM.DIST', 2.044067e-129, 2.044067e-129],
    ['DOLLAR', 'held', '$1,234.57'],
  ])
  const held = results.filter(({ file }) => file === 'held')
  expect(held.map(({ formula }) => nameOf(formula)).sort()).toEqual(HELD_FUNCTIONS.split(' '))
  const others = results.filter(({ file, plain }) => file !== 'held' && file !== plain)
  // its own column; rich text beside the file's value; results too near to each other
  expect(others.map(({ formula }) => nameOf(formula)).sort()).toEqual(
    'COLUMN HYPERLINK LOGNORM.DIST LOGNORMDIST SORTBY'.split(' '),
  )
}, 600_000)

it('a SORT leaves the range it sorts as it is for the other formulas', async () => {
  const b = await liveWorkbook(trickyBook())
  const sheet = b.sheet('Ledger')
  sheet.getRange('X8').setValue({ f: '=SORT(B2:B5)' })
  sheet.getRange('X20').setValue({ f: '=INDEX(B2:B5,1)&INDEX(B2:B5,4)' })
  sheet.getRange('X21').setValue({ f: '=VLOOKUP("c",A2:B5,2,FALSE)' })
  await b.settle()
  const at = ['X8', 'X11', 'X20', 'X21']
  expect(at.map((a1) => sheet.getRange(a1).getValue())).toEqual([100, 400, '400200', 400])
}, 60_000)
