// SPDX-License-Identifier: Apache-2.0
import type { WorkbookFile } from '../shared/desktop-api'

type SheetMeta = Pick<WorkbookFile['sheets'][number], 'chartSheet' | 'pivotRanges'>

/**
 * Why a cell of `sheet` cannot be edited, as a message key, or null when it can. A chart
 * sheet has no cells to save into; pivot output is baked into the worksheet, and
 * editing it would break the file's pivot semantics.
 */
export function cellEditRefusal(
  sheet: SheetMeta,
  row: number,
  column: number,
): 'appChartSheetNoEdit' | 'appPivotCellNoEdit' | null {
  if (sheet.chartSheet) return 'appChartSheetNoEdit'
  const inPivot = sheet.pivotRanges.some(
    (range) =>
      row >= range.startRow &&
      row <= range.endRow &&
      column >= range.startColumn &&
      column <= range.endColumn,
  )
  return inPivot ? 'appPivotCellNoEdit' : null
}
