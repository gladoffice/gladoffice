// SPDX-License-Identifier: Apache-2.0
// Which results of the local engine count when a workbook holds formulas it cannot compute
// (docs/spec/ai.md, sheet check). AGGREGATE(9, …) over a calculated array stays uncomputed.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { computeFormulaCells } from '../src/formats/xlsx-formulas'
import { run, tempDir } from './helpers'
import { book } from './xlsx-helpers'

const GAP = '=IFERROR(AGGREGATE(9,0,A1:A1*1),0)'

/** Of these formulas, in row 1 from column E on, those whose result counts. */
async function counted(file: string, formulas: readonly unknown[], sheet = 'table') {
  const wanted = formulas.map((_, index) => ({ row: 0, column: 4 + index }))
  const found = (await computeFormulaCells(file, new Map([[sheet, wanted]]))).get(sheet)
  return formulas.filter((_, index) => found?.get(`0|${4 + index}`))
}

it('a result counts unless its formula reads a cell the engine cannot compute', async () => {
  const kept = [
    '=A1*2',
    '=SUM(A:A)',
    '=IFERROR(1/A9,0)',
    '=RAND()',
    '=RANDBETWEEN(1,1000000)',
    '=NOW()',
    '=TODAY()',
    '=ROW(C1)+COLUMNS($A$1:C1)',
    '=ISFORMULA(C1)',
    '=ISFORMULA(A1)',
    '="C1 ROW("&A1&")"',
    '=INDIRECT("A1")',
    '=LET(x,A1,x*2)',
    '=IF(TRUE,1,A1)',
  ]
  const dropped = [
    '=C1*2',
    '=IFERROR(VLOOKUP(C1,$A$1:$B$3,2,FALSE),"none")',
    '=IFERROR(VLOOKUP(2,A1:C3,3,FALSE),"none")',
    '=IFERROR(MATCH(C1,A:A,0),0)',
    '=COUNTIF(A:A,c1)',
    '=COUNTIF($A$1 : $D$3,2)',
    '=SUM(2:2)',
    '=IFERROR(CHOOSE(C1,"x","y","z"),"-")',
    '="ROW("&C1&")"',
    '=LET(x,C1,x*2)',
    '=SUM(A1:INDEX(C:C,3))',
    '=SUM(A1:INDEX(A1:D3,3,4))',
    '=IFERROR(SUM(OFFSET(A1,0,2)),0)',
    '=IF(TRUE,1,C1)',
  ]
  const formulas = [...kept, ...dropped]
  const file = await book(tempDir(), [
    [3, 'a', GAP, null, ...formulas],
    [2, 'b', GAP],
    [1, 'c', GAP],
  ])
  // INDIRECT and OFFSET say nowhere which cell they read: with a gap in the workbook neither counts
  expect(await counted(file, formulas)).toEqual(kept.filter((f) => !f.includes('INDIRECT')))
  const whole = await book(tempDir(), [
    [3, 'a', 3, null, ...formulas],
    [2, 'b', 2],
    [1, 'c', 1],
  ])
  expect(await counted(whole, formulas)).toEqual(formulas)
})

it('a circular formula is 0 and what reads it counts from 0', async () => {
  const file = await book(tempDir(), [[1, '=SUM(A1:C1)', '=B1+5', '=IF(A1=1,3,E1)', '=D1*2']])
  const cells = [1, 2, 3, 4].map((column) => ({ row: 0, column }))
  const found = (await computeFormulaCells(file, new Map([['table', cells]]))).get('table')
  expect(cells.map(({ column }) => found?.get(`0|${column}`)?.formatted)).toEqual([
    '0',
    '0',
    '3',
    '6',
  ])
})

it('a formula the engine cannot parse and a name it does not know are cells it cannot compute', async () => {
  for (const gap of [
    '=SUM((A1:A2,A3:A3))',
    '=SUM(A1:A3 (A2,A3))',
    '=SUM(Table9[x])',
    '=NOSUCHNAME',
  ])
    for (const hidden of [gap, `=IFERROR(${gap.slice(1)},0)`]) {
      const formulas = [hidden, '=IFERROR(E1,0)', '=IFERROR(F1*2,0)', '=A1']
      const file = await book(tempDir(), [[1, null, null, null, ...formulas], [2], [3]])
      expect(await counted(file, formulas), hidden).toEqual(['=A1'])
    }
})

it('a name for whole columns or rows is read, also a relative one', async () => {
  const dir = tempDir()
  const formulas = ['=SUM(Cols)', '=SUM(Lines)', '=VLOOKUP(2,Look,2,FALSE)', '=SUM(Moving)']
  const file = await book(dir, [
    [3, 'a', null, null, ...formulas],
    [2, 'b'],
    [1, 'c'],
  ])
  const ops = join(dir, 'names.json')
  const names = { Cols: '$A:$A', Lines: '$2:$3', Look: '$A:$B', Moving: 'B:B' }
  writeFileSync(
    ops,
    JSON.stringify(
      Object.entries(names).map(([name, area]) => ({
        op: 'addDefinedName',
        name,
        ref: `table!${area}`,
      })),
    ),
  )
  expect((await run(['sheet', 'apply', file, '--ops', ops])).code).toBe(0)
  expect(await counted(file, formulas)).toEqual(formulas)
})

it('the cells a gap reaches are followed through names, tables, other sheets and long chains', async () => {
  const dir = tempDir()
  const [input, ops, file] = ['in.json', 'ops.json', 'book.xlsx'].map((name) => join(dir, name))
  const kept = ['=Plain*2', "=SUM('My Data'!A2:A3)", '=SUM(Sales[n])', '=IFERROR(G9,0)']
  const dropped = [
    '=IFERROR(Total*2,0)',
    '=IFERROR(Hidden,0)',
    "=COUNTIF('my data'!B:B,5)",
    '=COUNTIF(Sales[t],5)',
    '=COUNTIF(Sales,5)',
    '=J1+1',
    '=I1+1',
    '=IFERROR(D1,0)',
    '=IFERROR(D50,0)',
  ]
  const formulas = [...kept, ...dropped]
  // each formula of column C reads the one below, each of D the one above, from C1 on
  const chain = Array.from({ length: 49 }, (_, i) => [
    null,
    null,
    i === 48 ? "='My Data'!B2" : `=IFERROR(C${i + 3},0)`,
    `=IFERROR(D${i + 1},0)`,
  ])
  const sheets = [
    {
      name: 'table',
      rows: [[null, null, '=IFERROR(C2,0)', '=IFERROR(C1,0)', ...formulas], ...chain],
    },
    {
      name: 'My Data',
      rows: [
        ['n', 't'],
        [3, GAP],
        [4, 5],
      ],
    },
  ]
  writeFileSync(input!, JSON.stringify({ sheets }))
  expect((await run(['create', '--type', 'xlsx', '--from', input!, '--out', file!])).code).toBe(0)
  writeFileSync(
    ops!,
    JSON.stringify([
      { op: 'addDefinedName', name: 'Plain', ref: "'My Data'!$A$2" },
      { op: 'addDefinedName', name: 'Total', ref: "'My Data'!$B$2" },
      {
        op: 'addDefinedName',
        name: 'Hidden',
        ref: "IFERROR(AGGREGATE(9,0,'My Data'!$A$2*1),0)",
      },
      { op: 'addTable', sheet: 'My Data', range: 'A1:B3', name: 'Sales' },
    ]),
  )
  const applied = await run(['sheet', 'apply', file!, '--ops', ops!, '--json'])
  expect(applied.code, applied.stdout).toBe(0)
  expect(await counted(file!, formulas)).toEqual(kept)
})
