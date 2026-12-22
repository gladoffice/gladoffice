// SPDX-License-Identifier: Apache-2.0
// JSON as a table (docs/spec/conversions.md, 6. Sheets: JSON and HTML): a JSON list
// becomes the CSV the engine's text import opens, and the active sheet becomes records.
import { describe, expect, it } from 'vitest'
import { parseCsv } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import {
  cellModelValues,
  jsonSavesWhole,
  jsonTableCsv,
  jsonTableRows,
  sheetRecordsJson,
} from '../src/json-table'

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

  it('a cell whose text is rich text, or that has no value, saves what it shows', () => {
    const source = [
      ['a', 'b', 'c', 'd'],
      ['', 5, 'old', false],
    ]
    const cells = [
      [{ v: 'a' }, { v: 'b' }, { v: 'c' }, { v: 'd' }],
      [
        { p: {}, v: null },
        { p: {}, v: 5, t: 2 },
        { v: null, f: '=x' },
        { v: null, t: 3 },
      ],
      [{ p: {}, v: null }, {}, {}, {}],
    ]
    const display = [
      ['a', 'b', 'c', 'd'],
      ['line1\rline2\r\n', '5 apples\r\n', '', ''],
      ['new\rrow\r\n', '', '', ''],
    ]
    expect(JSON.parse(sheetRecordsJson(display, cellModelValues(cells), { source }))).toEqual([
      { a: 'line1\nline2', b: '5 apples' },
      { a: 'new\nrow' },
    ])
  })

  it('a date or time cell saves as ISO text', () => {
    const display = [
      ['Due', 'At', 'Took', 'Amount'],
      ['1/5/2024', '9:30', '36:00', '1,200'],
    ]
    const values = [
      ['Due', 'At', 'Took', 'Amount'],
      [45296, 0.3958333333333333, 1.5, 1200],
    ]
    const formats = [[], ['m/d/yyyy', 'h:mm', '[h]:mm', '#,##0']]
    expect(JSON.parse(sheetRecordsJson(display, values, { formats }))).toEqual([
      { Due: '2024-01-05', At: '09:30:00', Took: '36:00:00', Amount: 1200 },
    ])
    expect(JSON.parse(sheetRecordsJson(display, values, { formats, date1904: true }))).toEqual([
      { Due: '2028-01-06', At: '09:30:00', Took: '36:00:00', Amount: 1200 },
    ])
  })

  it('a JSON cell nobody edited saves its original value', () => {
    const source = JSON.stringify([
      { id: '42', price: '1.50', ok: 'TRUE', tags: ['navy', 'cobol'], note: null, blank: '' },
      { id: '43', price: 2, ok: false, tags: [], when: '2024-01-05' },
    ])
    const rows = jsonTableRows(source)!
    // the sheet the CSV path opened, with the second record's price edited to 3
    const display = [
      ['id', 'price', 'ok', 'tags', 'note', 'blank', 'when'],
      ['42', '1.5', 'TRUE', '["navy","cobol"]', '', '', ''],
      ['43', '3', 'FALSE', '[]', '', '', '1/5/2024'],
    ]
    const values = [
      display[0]!,
      [42, 1.5, true, null, null, null, null],
      [43, 3, false, null, null, null, 45296],
    ]
    const formats = [[], [], ['', '', '', '', '', '', 'm/d/yyyy']]
    const saved = JSON.parse(sheetRecordsJson(display, values, { formats, source: rows }))
    expect(saved).toEqual([
      { id: '42', price: '1.50', ok: 'TRUE', tags: ['navy', 'cobol'], note: null, blank: '' },
      { id: '43', price: 3, ok: false, tags: [], when: '2024-01-05' },
    ])
    // the keys keep the sheet's column order
    expect(Object.keys(saved[0])).toEqual(['id', 'price', 'ok', 'tags', 'note', 'blank'])
    // an emptied cell leaves its key out; a cell typed over takes the new value
    display[1]![3] = ''
    display[1]![0] = '44'
    values[1]![0] = 44
    expect(JSON.parse(sheetRecordsJson(display, values, { source: rows }))[0]).toEqual({
      id: 44,
      price: '1.50',
      ok: 'TRUE',
      note: null,
      blank: '',
    })
  })

  it('a JSON row or column that moved keeps the values nobody edited', () => {
    const A = { n: 'a', zip: '02134', size: '1.50', ok: 'TRUE', tags: ['x'], none: null }
    const B = { n: 'b', zip: '12345', size: 2, ok: 'FALSE', tags: ['y', 1], none: null }
    const C = { n: 'c', zip: '54321', size: 3, ok: 'TRUE', tags: [], none: null }
    const rows = jsonTableRows(JSON.stringify([A, B, C]))!
    const head = Object.keys(A)
    const a = ['a', '02134', 1.5, 'TRUE', '["x"]', '']
    const b = ['b', 12345, 2, 'FALSE', '["y",1]', '']
    const c = ['c', 54321, 3, 'TRUE', '[]', '']
    const save = (...sheet: (string | number)[][]) =>
      JSON.parse(
        sheetRecordsJson(
          sheet.map((row) => row.map(String)),
          sheet.map((row) => row.map((cell) => (typeof cell === 'number' ? cell : null))),
          { source: rows },
        ),
      )
    // a row deleted, rows sorted, and a row inserted with a number of its own
    expect(save(head, b, c)).toEqual([B, C])
    expect(save(head, c, b, a)).toEqual([C, B, A])
    const d = ['d', 99999, 4, '', '', '']
    expect(save(head, d, a, b, c)).toEqual([{ n: 'd', zip: 99999, size: 4, none: null }, A, B, C])
    // a number never takes the text of the code whose row it moved to
    const codes = jsonTableRows('[{"code":"007"},{"code":7},{"code":"x"}]')!
    expect(
      JSON.parse(
        sheetRecordsJson([['code'], ['7'], ['x']], [[null], [7], [null]], { source: codes }),
      ),
    ).toEqual([{ code: 7 }, { code: 'x' }])
    // a cell edited in a row that moved
    expect(save(head, ['b', 12345, 5, 'FALSE', '["y",1]', ''], c)).toEqual([{ ...B, size: 5 }, C])
    // a column deleted, and one inserted: the others are known by their headings
    expect(save(head.slice(1), b.slice(1), c.slice(1))).toEqual(
      [B, C].map(({ n: _n, ...rest }) => rest),
    )
    expect(save(['n', 'new', ...head.slice(1)], ['b', 12345, ...b.slice(1)])).toEqual([
      { ...B, new: 12345 },
    ])
  })

  it('only a list of records that comes back whole is saved in place', () => {
    for (const json of [
      '[{"name":"Ada","born":1815},{"name":"Grace","navy":true}]',
      '\uFEFF[ {"id":"0042", "price":1.50, "tags":["a",{"b":1e5}], "note":null, "s":"say \\"1\\\\"} ]',
      // a blank record between others, and years as keys
      '[{"2024":1},{},{"2024":0.1}]',
      // identifiers past 15 digits and codes stay text, so they are never mistaken for each other
      '[{"id":"1234567890123456789"},{"id":"1234567890123456788"},{"id":"02"},{"id":2},{"id":null},{}, {"id":2}]',
    ])
      expect(jsonSavesWhole(json), json).toBe(true)
    for (const json of [
      // records inside a structure, and lists of lists
      '{"version":3,"next":"abc","items":[{"id":1,"n":"x"}]}',
      '{"rows":[{"a":1}]}',
      '[["a","b"],[1,2]]',
      // what the parser drops: digits past a double's, a key given twice
      '[{"id":12345678901234567890}]',
      '[{"id":1,"more":{"x":0.12345678901234567891}}]',
      '[{"a":1,"a":2}]',
      // blank records at the end are outside the sheet's used range
      '[{"a":1},{}]',
      '[{"a":1},{"a":null}]',
      // two values of a column that a cell holds alike: a moved row could not tell which it had
      '[{"v":"1.1"},{"v":"1.10"}]',
      '[{"v":1},{"v":"1"}]',
      // headings a cell shows in other words
      '[{"":1}]',
      '[{"1.0":1}]',
      '[{"7028015141":1}]',
      '[{"a\\r\\nb":1}]',
      '{"a":1}',
      '[]',
    ])
      expect(jsonSavesWhole(json), json).toBe(false)
  })

  it('a JSON text with a carriage return nobody edited keeps it', () => {
    const rows = jsonTableRows('[{"note":"one\\r\\ntwo"}]')!
    expect(
      JSON.parse(sheetRecordsJson([['note'], ['one\ntwo']], [[], []], { source: rows })),
    ).toEqual([{ note: 'one\r\ntwo' }])
  })

  it('a rich-text cell saves its text without the document end', () => {
    const display = [['Name'], ['Ünïcode 中文\r\n'], ['one\rtwo\r\n']]
    expect(JSON.parse(sheetRecordsJson(display, [[], [], []]))).toEqual([
      { Name: 'Ünïcode 中文' },
      { Name: 'one\ntwo' },
    ])
  })
})
