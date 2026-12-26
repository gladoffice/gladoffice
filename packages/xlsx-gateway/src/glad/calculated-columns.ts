// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { offsetFormula, type Area } from './move-references'

// The editor already visits every formula when moving rows. Count matches there
// so an empty cell disqualifies a column without a second walk of the grid.
export function calculatedColumns(area: Area, headers = 1, totals = 0) {
  const first = area.startRow + headers
  const last = area.endRow - totals
  const columns = new Map<number, { formula: string; count: number }>()
  return {
    add(row: number, column: number, formula: string) {
      if (row < first || row > last || column < area.startColumn || column > area.endColumn) return
      if (row === first) columns.set(column, { formula, count: 1 })
      else {
        const candidate = columns.get(column)
        if (candidate && offsetFormula(candidate.formula, row - first, 0) === formula)
          candidate.count++
        else columns.delete(column)
      }
    },
    formulas() {
      return new Map(
        [...columns]
          .filter(([, c]) => c.count === last - first + 1)
          .map(([column, c]) => [column, c.formula]),
      )
    },
  }
}
