// SPDX-License-Identifier: Apache-2.0
// Where a new pivot's cells go (docs/spec/sheets-agent.md, Pivot cells).
import { parseAddress } from '../domain/cell-address'
import { pivotOutputArea, type PivotLayout } from '../domain/pivot-layout'

/**
 * A layout with its first cell at `targetCell`. Excel gives each report filter a row above the
 * body, then leaves one blank, and calls only the body the pivot's location.
 */
export function placePivot(layout: PivotLayout, targetCell: string) {
  const anchor = parseAddress(targetCell)
  const { fieldNames, pageFieldIndices = [], pageLevelItems, pageItems } = layout.definition
  const line = (...cells: string[]) =>
    Array.from({ length: layout.width }, (_, at) => cells[at] ?? null)
  const above = pageFieldIndices.map((field, page) =>
    line(fieldNames[field]!, pageLevelItems?.[page]?.[pageItems?.[page] ?? -1] ?? '(All)'),
  )
  if (above.length > 0) above.push(line())
  const location = pivotOutputArea({ ...anchor, row: anchor.row + above.length }, layout)
  return {
    anchor,
    matrix: [...above, ...layout.matrix],
    /** rows of `matrix` above the first data row */
    headerRows: above.length + layout.headerRows,
    /** every cell the pivot takes */
    block: { ...location, startRow: anchor.row },
    location,
  }
}
