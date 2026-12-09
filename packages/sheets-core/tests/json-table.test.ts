// SPDX-License-Identifier: Apache-2.0
// JSON as a table (docs/spec/conversions.md, 6. Sheets: JSON and HTML): a JSON list
// becomes the CSV the engine's text import opens, and the active sheet becomes records.
import { describe, expect, it } from 'vitest'
import { parseCsv } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { cellModelValues, jsonTableCsv, sheetRecordsJson } from '../src/json-table'

/** The rows the CSV open path reads from the JSON text. */
const rowsOf = (json: string) => {
  const csv = jsonTableCsv(json)
  expect(csv).not.toBeNull()
  return parseCsv(csv!, ',')
}

describe('JSON as a table', () => {
  it('an array of objects opens as a sheet with a header row', () => {
    const json = JSON.stringify([
      { name: 'Ada, Countess', born: 1815, active: true },
      { name: 'Grace "Amazing"', tags: ['navy', 'cobol'], born: 1906 },
      { name: 'Null', born: null, extra: { a: 1 } },
    ])
    expect(rowsOf(json)).toEqual([
      ['name', 'born', 'active', 'tags', 'extra'],
      ['Ada, Countess', '1815', 'TRUE', '', ''],
      ['Grace "Amazing"', '1906', '', '["navy","cobol"]', ''],
      ['Null', '', '', '', '{"a":1}'],
    ])
    // a byte-order mark in front of the text is not part of the JSON
    expect(rowsOf('\uFEFF[{"a":1}]')).toEqual([['a'], ['1']])
  })

  it('a rows object and an array of arrays open as a sheet', () => {
    expect(rowsOf('[["x","y"],[1,2],[3]]')).toEqual([['x', 'y'], ['1', '2'], ['3']])
    expect(rowsOf('{"title":"T","rows":[{"a":1},{"b":2}],"other":[1]}')).toEqual([
      ['a', 'b'],
      ['1', ''],
      ['', '2'],
    ])
    // an object whose only list is one
    expect(rowsOf('{"meta":{"n":1},"items":[{"id":"x"}]}')).toEqual([['id'], ['x']])
  })

  it('JSON that is not a table is refused', () => {
    for (const json of [
      '{"a":1}',
      '{"a":[1],"b":[2]}',
      '"text"',
      '42',
      '[]',
      '[1,2,3]',
      '[{"a":1},[1]]',
      '{ not json',
    ])
      expect(jsonTableCsv(json), json).toBeNull()
  })

  it('a boolean opened through the CSV path saves as a boolean again', () => {
    const json = sheetRecordsJson(
      [
        ['name', 'navy'],
        ['Grace', 'TRUE'],
        ['Ada', 'FALSE'],
      ],
      [
        ['name', 'navy'],
        ['Grace', 'TRUE'],
        ['Ada', 'FALSE'],
      ],
    )
    expect(JSON.parse(json)).toEqual([
      { name: 'Grace', navy: true },
      { name: 'Ada', navy: false },
    ])
  })

  it('the active sheet saves as an array of typed objects', () => {
    const display = [
      ['Name', 'Score', '', 'Name', 'Ok'],
      ['Ada', '95.5%', 'x', 'Lovelace', 'TRUE'],
      ['', '', '', '', ''],
      ['Bob', '1,200', '', '', 'FALSE'],
    ]
    const values = [
      ['Name', 'Score', null, 'Name', 'Ok'],
      ['Ada', 0.955, 'x', 'Lovelace', true],
      [null, null, null, null, null],
      ['Bob', 1200, null, null, false],
    ]
    const json = sheetRecordsJson(display, values)
    expect(json.startsWith('[\n  {\n    "Name": "Ada"')).toBe(true)
    expect(JSON.parse(json)).toEqual([
      { Name: 'Ada', Score: 0.955, C: 'x', 'Name 2': 'Lovelace', Ok: true },
      {},
      { Name: 'Bob', Score: 1200, Ok: false },
    ])
    // a sheet saved as JSON opens again as the same table
    expect(rowsOf(json)).toEqual([
      ['Name', 'Score', 'C', 'Name 2', 'Ok'],
      ['Ada', '0.955', 'x', 'Lovelace', 'TRUE'],
      ['', '', '', '', ''],
      ['Bob', '1200', '', '', 'FALSE'],
    ])
    // a heading that a numbered repeat already took is numbered too: no column is lost
    const clash = [
      ['Name', 'Name', 'Name 2'],
      ['A', 'B', 'C'],
    ]
    expect(JSON.parse(sheetRecordsJson(clash, clash))).toEqual([
      { Name: 'A', 'Name 2': 'B', 'Name 2 2': 'C' },
    ])
  })

  it('a number shown through a number format saves as a number', () => {
    // the grid's view values hold the formatted text; the cell model keeps the number
    // (getCellDatas: t 1 string, 2 number, 3 boolean; a formula result has no t)
    const cells = [
      [
        { v: 'Category', t: 1 },
        { v: 'Q1', t: 1 },
        { v: 'Ok', t: 1 },
        { v: 'Code', t: 1 },
      ],
      [
        { v: 'Rent', t: 1 },
        { v: 25500, f: '=SUM(B2:D2)' },
        { v: 1, t: 3 },
        { v: '007', t: 4 },
      ],
      [{ v: 'Salaries', t: 1 }, { v: '192000', t: 2 }, { v: 0, t: 3 }, null],
    ]
    const display = [
      ['Category', 'Q1', 'Ok', 'Code'],
      ['Rent', '25,500', 'TRUE', '007'],
      ['Salaries', '192,000', 'FALSE', ''],
    ]
    expect(JSON.parse(sheetRecordsJson(display, cellModelValues(cells)))).toEqual([
      { Category: 'Rent', Q1: 25500, Ok: true, Code: '007' },
      { Category: 'Salaries', Q1: 192000, Ok: false },
    ])
  })

  it('a rich-text cell saves its text without the document end', () => {
    const display = [['Name'], ['Ünïcode 中文\r\n'], ['one\rtwo\r\n']]
    expect(JSON.parse(sheetRecordsJson(display, [[], [], []]))).toEqual([
      { Name: 'Ünïcode 中文' },
      { Name: 'one\ntwo' },
    ])
  })
})
