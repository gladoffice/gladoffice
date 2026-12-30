// SPDX-License-Identifier: Apache-2.0
// Where a new pivot's cells go (docs/spec/sheets-agent.md, Pivot cells).
import { parseAddress, parseRange } from '../domain/cell-address'
import { pivotOutputArea, type PivotLayout } from '../domain/pivot-layout'
import type { CellArea } from '../gateway/xlsx-structure'

/** The cells of a pivot whose body is `location`: with its report filters, two columns wide, and
 *  the blank row below them. */
export const pivotTaken = (location: CellArea, filters: number): CellArea =>
  filters === 0
    ? location
    : {
        ...location,
        startRow: Math.max(0, location.startRow - filters - 1),
        endColumn: Math.max(location.endColumn, location.startColumn + 1),
      }

export const pivotBlock = (ref: string, xml: string) =>
  pivotTaken(parseRange(ref), [...xml.matchAll(/<pageField\b/g)].length)

export function splitsPivot(area: CellArea, axis: 'row' | 'column', at: number, delta: number) {
  const first = axis === 'row' ? area.startRow : area.startColumn
  const last = axis === 'row' ? area.endRow : area.endColumn
  return at <= last && (delta > 0 ? at > first : at - delta > first)
}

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
