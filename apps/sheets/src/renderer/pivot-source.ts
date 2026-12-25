// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { LazyWorkbookState, UniverWorksheet } from './univer-state'
import { inferContinuousRegion, type TableRegion } from './table-actions'
import { tablesNow } from './table-references'

/// Infer only from a complete model: unloaded cells look like blank boundaries.
/// Explicit selections are always authoritative, including single-row ranges.
export function resolvePivotSource(
  worksheet: UniverWorksheet,
  selection: TableRegion,
  state: LazyWorkbookState | null,
): TableRegion {
  if (
    selection.startRow !== selection.endRow ||
    selection.startColumn !== selection.endColumn ||
    !state?.flags.preloadComplete
  ) {
    return selection
  }
  const sheetId = worksheet.getSheetId()
  const contains = (range: TableRegion) =>
    selection.startRow >= range.startRow &&
    selection.startRow <= range.endRow &&
    selection.startColumn >= range.startColumn &&
    selection.startColumn <= range.endColumn

  // File tables are not necessarily installed in Univer's table service.
  const table = tablesNow(state).find(
    ({ sheetId: on, area }) => on === sheetId && area && contains(area),
  )
  if (table?.area) {
    if (table.headers !== 1) return selection
    // Without the totals, which would count double: a row inserted at the totals row is table data.
    const source = { ...table.area, endRow: table.area.endRow - table.totals }
    return source.endRow > source.startRow ? source : selection
  }
  return inferContinuousRegion(worksheet, selection.startRow, selection.startColumn) ?? selection
}
