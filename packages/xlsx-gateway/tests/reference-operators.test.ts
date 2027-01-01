// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Reference operators
import { expect, it } from 'vitest'
import { sharedCells, withoutReferenceOperators } from '../src/glad/reference-operators'
import { namedFormulas } from '../src/glad/table-references'

const read = (formula: string) =>
  withoutReferenceOperators(formula, (left, right) => sharedCells(left, right, { home: 'Data' }))

it('two references with a space between them are the cells they share', () => {
  for (const [formula, expected] of [
    ['=SUM(H1:H3 A2:J2)', '=SUM(H2)'],
    ['=(C2:D3 D3:E4)', '=(D3)'],
    ['=A1:C9\n\t B2:F5*2', '=B2:C5*2'],
    ['=B:B 3:3', '=B3'],
    ['=$B:$D C:F', '=C:$D'],
    ['=2:5 $4:$9', '=$4:5'],
    ['=A1:J9 B2:F5 C:C', '=C2:C5'],
    ['=(A1:C3) ((B2:D4))', '=B2:C3'],
    ['=C3:A1 B9:B1', '=B1:B3'],
    ['=A1 : C3 B1 : B9', '=B1:B3'],
    ["='My Sheet'!A1:C3 'my sheet'!B2:B9", "='My Sheet'!B2:B3"],
    ['=Data!A1:C3 B2', '=Data!B2'],
    ['=SUM(A1:B2 C3)', '=SUM(#NULL!)'],
    ['=A1 B2 A:B', '=#NULL!'],
    ['="A1 A1"&A1:A2 A2:A3&"B1 B1"', '="A1 A1"&A2&"B1 B1"'],
    ['=IF(A1:C1 B1:B3>0,"a b",Data!A1 )', '=IF(B1>0,"a b",Data!A1 )'],
  ] as const)
    expect(read(formula), formula).toBe(expected)
})

it('a space that says nothing stays, and so does what the text does not tell', () => {
  for (const formula of [
    '=A1 + B1',
    '= A1',
    '=SUM( A1 )',
    '=SUM( A1 , B1 )',
    '=SUM (A1)',
    '=A1 >= B1',
    '=A1 & " " & B1',
    '="A1:B2 B1:B3"',
    '="say ""A1 A1"" twice"',
    "='A1 B2'!A1",
    "='It''s A1 A1'!B2 + 1",
    "=SUM('A1 B2'!A1:B2 )",
    '=SUM(Items[Unit cost])',
    "=SUM(Items[[#This Row],[a'] A1 B1]])",
    "=[1]Data!A1 + '[Book 2.xlsx]A B'!A1",
    '=SUM({1, 2; 3 ,4})',
    '=IF(A1 = 1, TRUE , FALSE )',
    '=A1 -B1',
    '=A1% + 2',
    '=AREAS(A1:B2)',
    '=1 A1',
    // what it is depends on a name, a table, a function, another sheet
    '=Jan Sales',
    '=Items[Cost] 3:3',
    '=A1:B2 INDEX(A:A,1)',
    '=A1:B2 Other!A1:B2',
    '=A1:B2 [1]Data!A1',
    '=(A1,B2) A1:B2',
    '=Jan:Mar!A1:B2 A1',
    // brackets that do not close
    '=SUM(A1:B2 B2',
    '=A1:B2 B2)',
  ])
    expect(read(formula), formula).toBe(formula)
})

it('AREAS of a union counts each part', () => {
  expect(read('=AREAS((A1:B2,D4))')).toBe('=(AREAS(A1:B2)+AREAS(D4))')
  expect(read("=2*areas(( A1, ('b c'!B2,C3) ))")).toBe("=2*(AREAS(A1)+AREAS('b c'!B2)+AREAS(C3))")
  expect(read('=AREAS((A1:B2 B2,D4))')).toBe('=(AREAS(B2)+AREAS(D4))')
  expect(read('=AREAS ( (A1,B2) )')).toBe('=(AREAS(A1)+AREAS(B2))')
  const fixed = withoutReferenceOperators(
    '=AREAS((B2:B5 $B$3,C3))',
    (a, b) => `CROSS.REF(${a},${b})`,
  )
  expect(fixed).toBe('=(AREAS(CROSS.REF(B2:B5,$B$3))+AREAS(C3))')
  expect(read('="AREAS((A1,B2))"')).toBe('="AREAS((A1,B2))"')
  expect(read('=MYAREAS((A1,B2))')).toBe('=MYAREAS((A1,B2))')
  expect(read('=AREAS((A1,2))')).toBe('=AREAS((A1,2))')
})

it('a formula read for other cells too is left where a fixed end meets one that moves', () => {
  const moves = (left: string, right: string) => sharedCells(left, right, { moves: true })
  expect(moves('A1:A9', 'A3:B12')).toBe('A3:A9')
  expect(moves('$A$1:$A$9', '$A$3:$B$12')).toBe('$A$3:$A$9')
  expect(moves('$B$2:$M$13', '3:3')).toBeUndefined()
  expect(moves('$B:$B', '3:3')).toBe('$B3')
  expect(moves('$A$1:$A$9', 'A3')).toBeUndefined()
  // its own sheet is not known there
  expect(moves('Data!A1:A9', 'A3')).toBeUndefined()
})

it('names for fixed cells cross as their cells for the headless engine', () => {
  const engine = namedFormulas(
    ['Data', 'Plan'],
    [
      { name: 'Jan', formula: 'Data!$B$2:$B$9' },
      { name: 'Sales', formula: 'Data!$3:$3' },
      { name: 'Mine', formula: 'Data!B2:B9' },
      { name: 'Jan', formula: 'Plan!$C$1:$C$9', sheetIndex: 1 },
    ],
  )
  expect(engine('SUM(jan Sales)*2', 'Data')).toBe('SUM(Data!$B$3)*2')
  for (const formula of ['Mine Sales', 'LET(Jan,A1:A2,Jan Sales)'])
    expect(engine(formula, 'Data')).toBe(formula)
  // another sheet's name of its own, and cells of another sheet
  expect(engine('Jan Sales', 'Plan')).toBe('Jan Sales')
  expect(engine('Jan 5:5', 'Plan')).toBe('Plan!$C5')
})
