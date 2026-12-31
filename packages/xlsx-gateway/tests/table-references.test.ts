// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  editTableReferences,
  namedFormulas,
  tableRequest,
  withStoredRows,
  withTableName,
} from '../src/glad/table-references'

it('a calculated name is written out where it means the same in every cell', () => {
  const use = (body: string, formula = 'Rate*2') =>
    namedFormulas(['Data'], [{ name: 'Rate', formula: body }])!(formula, 'Data')
  for (const body of [
    '0.19',
    '"a, b"&"[c]"',
    'TRUE',
    '-Data!$B$1*(1+19%)',
    'SUM(Data!$A$1:$A$9)/COUNT(Data!$A:$A,Data!$B$2)',
    'SUM(Sales[Amount])*1.2',
    '1E-4',
    'MIN(Data!$A$1,100)',
    'MAX(0,SUM(Data!$A$1:$A$9)-(1.5E+3+.5)*2)',
  ])
    expect(use(body), body).toBe(`(${body})*2`)
  for (const body of [
    'Data!$A$1:$A$9*2', // Excel: an array, or the cell of the same row
    'SUM(Data!$A$1:$A$9*2)',
    'Data!$A1*2',
    '$A$1*2',
    'SUM(Data!A1:A9)',
    'SUM(Jan:Mar!$A$1)',
    'SUM([1]Data!$A$1)',
    'Other*2',
    'Sales[Amount]*2',
    'OFFSET(Data!$A$1,0,0,3)',
    'SUM(Data!$A$1:$A$9,Data!$B$1:$B$9 Data!$A$2:$C$2)',
    '{1,2,3}',
  ])
    expect(use(body), body).toBe('AGGREGATE(0,0,1)*2')
  expect(use('Data!$A$1')).toBe('Rate*2')
  expect(use('ROUND(1.5,0)')).toBe('AGGREGATE(0,0,1)*2')
  expect(use('0.19', '_xlfn.LET(_xlpm.rate,2,_xlpm.rate*Rate)')).toBe(
    '_xlfn.LET(_xlpm.rate,2,_xlpm.rate*(0.19))',
  )
  // the engine cannot tell the two apart
  expect(use('0.19', 'IFERROR(LET(Rate,2,Rate),0)')).toBe('AGGREGATE(0,0,1)')
  expect(use('Data!$A$1', 'LET(Rate,2,Rate)')).toBe('LET(Rate,2,Rate)')
  expect(use('0.19', '"Rate"&Other')).toBe('"Rate"&Other')
})

describe('table references in formula text', () => {
  it('are found with their brackets and apostrophes, and nothing else is', () => {
    const found: [string, string][] = []
    const formula =
      "SUM(Items[Cost],Ítems_2[[#Totals],[a'[b']]:[c]])+\"Items[Cost]\"+'Items[Cost]'!A1+[1]Book!Items[Cost]+Items[]"
    const same = editTableReferences(formula, (table, asked) => {
      found.push([table, asked])
      return undefined
    })
    expect(same).toBe(formula)
    expect(found).toEqual([
      ['Items', 'Cost'],
      ['Ítems_2', "[#Totals],[a'[b']]:[c]"],
      ['Items', ''],
    ])
    expect(editTableReferences('SUM(Items[Cost])*2', () => 'A1:A2')).toBe('SUM(A1:A2)*2')
    // beside a colon
    const ends = editTableReferences('SUM(A[a]:B[b] , C[c],D[d] : E1)', (name, _, isEnd) =>
      isEnd ? name : '-',
    )
    expect(ends).toBe('SUM(A:B , -,D : E1)')
  })

  it('ask for parts and columns', () => {
    for (const [asked, parts, columns] of [
      ['', [], []],
      ['Cost', [], ['cost']],
      ['Net price ', [], ['net price ']],
      ['Per\r\nunit', [], ['per\nunit']],
      ["'# Left", [], ['# left']],
      ['#Data', ['#data'], []],
      ['@Cost', ['#this row'], ['cost']],
      ['@', ['#this row'], []],
      ['@[Unit Price]', ['#this row'], ['unit price']],
      ['@[a]:[b]', ['#this row'], ['a', 'b']],
      ['[#Headers],[#Data],[a]:[b]', ['#headers', '#data'], ['a', 'b']],
      [' [#This Row], [a] ', ['#this row'], ['a']],
    ] as const)
      expect(tableRequest(asked), asked).toEqual({ parts, columns })
  })

  it('get the name of the table they stand in, and another workbook does not', () => {
    expect(
      withTableName("[@Cost]*[@[Unit Price]]+SUM([Cost])+Fees[Fee]+[@['# Left]]", 'Items'),
    ).toBe("Items[@Cost]*Items[@[Unit Price]]+SUM(Items[Cost])+Fees[Fee]+Items[@['# Left]]")
    const others = '[1]Sheet1!A1+\'[Book 2.xlsx]A\'!A1+[1]!Rate+"[Cost]"'
    expect(withTableName(others, 'Items')).toBe(others)
  })

  it('are stored without the @ a person writes', () => {
    expect(withStoredRows('Items[@Cost]*Items[@[Unit Price]]+Items[@]')).toBe(
      'Items[[#This Row],[Cost]]*Items[[#This Row],[Unit Price]]+Items[#This Row]',
    )
    expect(withStoredRows('SUM(Items[@[a]:[b]])&"Items[@Cost]"')).toBe(
      'SUM(Items[[#This Row],[a]:[b]])&"Items[@Cost]"',
    )
    expect(withStoredRows("Items[Cost]+Items['@Cost]")).toBe("Items[Cost]+Items['@Cost]")
  })
})
