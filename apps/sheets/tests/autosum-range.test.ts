// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { autosumRange } from '../src/renderer/autosum-range'

/** a sheet of numbers at these "row,column" keys */
const numbers =
  (...cells: string[]) =>
  (row: number, column: number) =>
    cells.includes(`${row},${column}`)

describe('autosumRange', () => {
  it('Sheets AutoSum on one cell sums the numbers above it, else those to its left', () => {
    // A1:A2 above A3
    expect(autosumRange(2, 0, numbers('0,0', '1,0'))).toEqual({
      startRow: 0,
      startColumn: 0,
      endRow: 1,
      endColumn: 0,
    })
    // stops at the first cell without a number
    expect(autosumRange(3, 0, numbers('0,0', '2,0'))).toEqual({
      startRow: 2,
      startColumn: 0,
      endRow: 2,
      endColumn: 0,
    })
    // nothing above: the numbers to the left (A2:B2 for C2)
    expect(autosumRange(1, 2, numbers('1,0', '1,1'))).toEqual({
      startRow: 1,
      startColumn: 0,
      endRow: 1,
      endColumn: 1,
    })
    expect(autosumRange(0, 0, numbers())).toBeNull()
    expect(autosumRange(4, 4, numbers('0,0'))).toBeNull()
  })
})
