// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, A file's own tables, shapes and visuals.
import { describe, expect, it } from 'vitest'
import {
  newColumnNames,
  tableColumnsDelete,
  tableColumnsInsert,
  tableRowsDelete,
  tableRowsInsert,
  TableEditError,
} from '../src/table-edits'

// A1:C4: header row 0, data rows 1-3, columns A-C
const TABLE = { startRow: 0, endRow: 3, startColumn: 0, endColumn: 2 }

describe('table edits', () => {
  it('places row and column edits inside and after a table', () => {
    expect(tableRowsInsert(TABLE, 2, 1)).toEqual({
      index: 2,
      count: 1,
      area: { ...TABLE, endRow: 4 },
      append: false,
    })
    expect(tableRowsInsert(TABLE, undefined, 2)).toMatchObject({ index: 4, append: true })
    // above a totals row the insert is inside the table
    expect(tableRowsInsert({ ...TABLE, totalsRows: 1 }, undefined, 1)).toMatchObject({
      index: 3,
      append: false,
    })
    expect(tableRowsDelete(TABLE, 1, 2)).toEqual({
      index: 1,
      count: 2,
      area: { ...TABLE, endRow: 1 },
      append: false,
    })
    expect(tableColumnsInsert(TABLE, 1, 1)).toMatchObject({ index: 0, append: false })
    expect(tableColumnsInsert(TABLE, undefined, 1)).toEqual({
      index: 3,
      count: 1,
      area: { ...TABLE, endColumn: 3 },
      append: true,
    })
    expect(tableColumnsDelete(TABLE, 3, 1)).toMatchObject({ index: 2, area: { endColumn: 1 } })
    expect(newColumnNames('Cost', 3)).toEqual(['Cost', 'Cost2', 'Cost3'])
  })

  it('refuses edits that would leave a table without data or columns', () => {
    expect(() => tableRowsDelete(TABLE, 1, 3)).toThrow(TableEditError)
    expect(() => tableRowsDelete(TABLE, 3, 2)).toThrow('outside')
    expect(() => tableRowsInsert(TABLE, 5, 1)).toThrow('outside')
    expect(() => tableColumnsDelete(TABLE, 1, 3)).toThrow('at least one column')
    expect(() => tableColumnsInsert(TABLE, 5, 1)).toThrow('outside')
  })
})
