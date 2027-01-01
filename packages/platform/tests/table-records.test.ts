// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import { copiedRows, parseCsv, rowsAsText, toRecords } from '../src/table-records'

describe('a table of records', () => {
  it('parses quotes, escaped quotes, CRLF and blank lines', () => {
    const rows = parseCsv('Name,Note\r\n"Lovelace, Ada","said ""hi"""\r\n\r\nTuring,x\n')
    expect(rows).toEqual([
      ['Name', 'Note'],
      ['Lovelace, Ada', 'said "hi"'],
      ['Turing', 'x'],
    ])
  })

  it('detects tab-separated data pasted from a spreadsheet', () => {
    expect(parseCsv('Name\tCity\nAda\tLondon')).toEqual([
      ['Name', 'City'],
      ['Ada', 'London'],
    ])
  })

  it('detects semicolons (European Excel)', () => {
    expect(parseCsv('a;b\n1;2')[1]).toEqual(['1', '2'])
  })

  it('the rows of a workbook read back from their text, with a cell a row does not have', () => {
    const sparse = ['Lin']
    sparse[2] = 'a\tb "c"\nd'
    const rows = [['Name', 'Town', 'Note'], sparse]
    expect(parseCsv(rowsAsText(rows))).toEqual([
      ['Name', 'Town', 'Note'],
      ['Lin', '', 'a\tb "c"\nd'],
    ])
  })

  it('copied rows keep empty cells and lines, and a quote inside a cell', () => {
    expect(copiedRows('\ta\r\n\r\n""\t "x"\n')).toEqual([['', 'a'], [''], ['', ' "x"']])
    expect(copiedRows('"a"b\t"""q"""\n"open\tend')).toEqual([
      ['"a"b', '"q"'],
      ['"open', 'end'],
    ])
    expect(copiedRows('"a\r\n\tb"')).toEqual([['a\n\tb']])
  })

  it('a record has every column, an empty text for a cell its row lacks', () => {
    expect(toRecords([['Name', 'Town'], ['Ada']])).toEqual({
      headers: ['Name', 'Town'],
      records: [{ Name: 'Ada', Town: '' }],
    })
  })
})
