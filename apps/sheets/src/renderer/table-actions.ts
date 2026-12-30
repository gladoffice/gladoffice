// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { TableNow } from './table-references'
import type { UniverWorksheet } from './univer-state'

export interface TableRegion {
  readonly startRow: number
  readonly startColumn: number
  readonly endRow: number
  readonly endColumn: number
}

function cellHasValue(worksheet: UniverWorksheet, row: number, column: number): boolean {
  try {
    const cell = worksheet.getRange(row, column, 1, 1)
    // getValue returns the raw value (null for empty); getDisplayValue covers formatted empties
    const raw = (cell as unknown as { getValue?: () => unknown }).getValue?.()
    if (raw !== null && raw !== undefined && raw !== '') {
      if (typeof raw === 'object') {
        const v = (raw as { v?: unknown }).v
        if (v !== undefined) return v !== null && v !== ''
      } else {
        return true
      }
    }
    const display = (
      cell as unknown as { getDisplayValue?: () => string | null }
    ).getDisplayValue?.()
    return display !== null && display !== undefined && display !== ''
  } catch {
    return false
  }
}

/**
 * Infer the continuous data region (Excel CurrentRegion) around the anchor
 * cell. Expands outward while any cell on the adjacent edge has a value,
 * bounded by the sheet's used extent. Returns null when the anchor itself
 * is empty or the region would be a single cell.
 */
export function inferContinuousRegion(
  worksheet: UniverWorksheet,
  anchorRow: number,
  anchorColumn: number,
): TableRegion | null {
  if (!cellHasValue(worksheet, anchorRow, anchorColumn)) return null
  let startRow = anchorRow
  let endRow = anchorRow
  let startColumn = anchorColumn
  let endColumn = anchorColumn
  const lastRow = Math.max(anchorRow, worksheet.getLastRow())
  const lastColumn = Math.max(anchorColumn, worksheet.getLastColumn())
  let grew = true
  while (grew) {
    grew = false
    if (startRow > 0) {
      for (let c = startColumn; c <= endColumn; c += 1) {
        if (cellHasValue(worksheet, startRow - 1, c)) {
          startRow -= 1
          grew = true
          break
        }
      }
    }
    if (endRow < lastRow) {
      for (let c = startColumn; c <= endColumn; c += 1) {
        if (cellHasValue(worksheet, endRow + 1, c)) {
          endRow += 1
          grew = true
          break
        }
      }
    }
    if (startColumn > 0) {
      for (let r = startRow; r <= endRow; r += 1) {
        if (cellHasValue(worksheet, r, startColumn - 1)) {
          startColumn -= 1
          grew = true
          break
        }
      }
    }
    if (endColumn < lastColumn) {
      for (let r = startRow; r <= endRow; r += 1) {
        if (cellHasValue(worksheet, r, endColumn + 1)) {
          endColumn += 1
          grew = true
          break
        }
      }
    }
  }
  // Need at least header plus one data row
  if (endRow <= startRow) return null
  return { startRow, startColumn, endRow, endColumn }
}

/** The rows a list command takes for one cell: a table's data rows, or the filled cells around it. */
export function listAround(
  worksheet: UniverWorksheet,
  table: TableNow | null | undefined,
  cell: { getRow(): number; getColumn(): number },
): TableRegion | null {
  return table?.area
    ? {
        ...table.area,
        startRow: table.area.startRow + table.headers,
        endRow: table.area.endRow - table.totals,
      }
    : inferContinuousRegion(worksheet, cell.getRow(), cell.getColumn())
}

/** Whether the first row names the columns: nothing but text, one of it over numbers alone. A
 *  hundred rows tell. */
export function startsWithHeader(worksheet: UniverWorksheet, area: TableRegion): boolean {
  const { startRow, startColumn, endRow, endColumn } = area
  const height = Math.min(endRow - startRow, 100) + 1
  const [first = [], ...below] = worksheet
    .getRange(startRow, startColumn, height, endColumn - startColumn + 1)
    .getRawValues()
  const isNumbers = (at: number) => {
    const values = below.map((row) => row[at]).filter((value) => value !== null && value !== '')
    return values.length > 0 && values.every((value) => typeof value === 'number')
  }
  return (
    first.every((value) => value === null || typeof value === 'string') &&
    first.some((value, at) => value && isNumbers(at))
  )
}
