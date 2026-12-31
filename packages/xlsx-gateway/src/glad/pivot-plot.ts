// SPDX-License-Identifier: Apache-2.0
// Whether a chart is that of a whole PivotTable (docs/spec/editors/spreadsheet.md, PivotCharts), for
// the editor when it makes one and for the save.
import { parseRange } from '../domain/cell-address'
import { splitSheetLocation } from './sheet-references'

export interface PlottedPivot {
  readonly sheet: string
  readonly outputRef: string
  readonly firstDataRow: number
  readonly firstDataCol: number
  /** how many lines of grand totals it ends with */
  readonly totalRows: number
  readonly totalColumns: number
}

const CELLS = /^\$?[A-Z]+\$?\d+(:\$?[A-Z]+\$?\d+)?$/

/** Whether the ranges plot all values of the PivotTable and nothing beside it. Its grand totals may
 *  be there or not: Excel plots none. So may its header rows above the values: with a column field
 *  there are two, and a chart takes only the first for its names. */
export function plotsPivot(refs: readonly string[], pivot: PlottedPivot): boolean {
  if (refs.length === 0) return false
  const area = parseRange(pivot.outputRef)
  const top = area.startRow + pivot.firstDataRow
  const left = area.startColumn + pivot.firstDataCol
  const bottom = area.endRow - pivot.totalRows
  const right = area.endColumn - pivot.totalColumns
  const plotted = new Set<string>()
  for (const ref of refs) {
    const split = splitSheetLocation(ref)
    if (split?.sheet.toLowerCase() !== pivot.sheet.toLowerCase() || !CELLS.test(split.target))
      return false
    const cells = parseRange(split.target)
    if (cells.startRow < area.startRow || cells.endRow > area.endRow) return false
    if (cells.startColumn < left || cells.endColumn > area.endColumn) return false
    for (let row = cells.startRow; row <= cells.endRow; row++)
      for (let column = cells.startColumn; column <= cells.endColumn; column++)
        if (row >= top && row <= bottom && column <= right) plotted.add(`${row},${column}`)
  }
  return plotted.size > 0 && plotted.size === (bottom - top + 1) * (right - left + 1)
}
