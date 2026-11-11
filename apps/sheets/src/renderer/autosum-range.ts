// SPDX-License-Identifier: Apache-2.0
/**
 * Excel's AutoSum on one cell (Alt+=, Home › AutoSum): the numbers right above it, or
 * else right to its left, become the function's range. Null when neither side has a
 * number next to the cell.
 */
export interface AutosumRange {
  readonly startRow: number
  readonly startColumn: number
  readonly endRow: number
  readonly endColumn: number
}

export function autosumRange(
  row: number,
  column: number,
  isNumber: (row: number, column: number) => boolean,
): AutosumRange | null {
  let top = row
  while (top > 0 && isNumber(top - 1, column)) top -= 1
  if (top < row) return { startRow: top, startColumn: column, endRow: row - 1, endColumn: column }
  let left = column
  while (left > 0 && isNumber(row, left - 1)) left -= 1
  if (left < column) return { startRow: row, startColumn: left, endRow: row, endColumn: column - 1 }
  return null
}
