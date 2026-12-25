// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  editTableReferences,
  tableRequest,
  withStoredRows,
  withTableName,
} from '../src/glad/table-references'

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
