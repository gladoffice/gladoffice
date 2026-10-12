// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { cellEditRefusal } from '../src/renderer/sheet-edit-guard'

const pivot = { startRow: 2, endRow: 4, startColumn: 1, endColumn: 3 }

describe('cellEditRefusal', () => {
  it("a chart sheet's cells cannot be edited", () => {
    const chart = { chartSheet: true, pivotRanges: [] }
    expect(cellEditRefusal(chart, 0, 0)).toBe('appChartSheetNoEdit')
    expect(cellEditRefusal(chart, 500, 20)).toBe('appChartSheetNoEdit')
  })

  it('refuses cells inside pivot output and allows the rest of a worksheet', () => {
    const sheet = { chartSheet: false, pivotRanges: [pivot] }
    expect(cellEditRefusal(sheet, 3, 2)).toBe('appPivotCellNoEdit')
    expect(cellEditRefusal(sheet, 0, 0)).toBeNull()
    expect(cellEditRefusal(sheet, 5, 2)).toBeNull()
  })
})
