// SPDX-License-Identifier: Apache-2.0
// Where a copy_range lands, Paste Special › Transpose included, and what it refuses; upstream's
// expansion of copy_range and move_range asks it (domain/workbook-dsl.ts).
import { columnIndex, parseRange, rangeCellCount } from '../domain/cell-address'

interface Copy {
  readonly op: string
  readonly sheetId: string
  readonly source: string
  readonly sourceSheetId?: string | undefined
  readonly target: string
  readonly filterColumn?: string | undefined
  readonly filterValues?: readonly string[] | undefined
  readonly paste?: 'all' | 'values' | 'formulas' | 'formats' | undefined
  readonly transpose?: boolean | undefined
}

export function copyTargetBounds(operation: Pick<Copy, 'op' | 'source' | 'target' | 'transpose'>): {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
} {
  const source = parseRange(operation.source)
  const target = parseRange(operation.target)
  if (rangeCellCount(target) === 1) {
    const rows = source.endRow - source.startRow
    const columns = source.endColumn - source.startColumn
    const transpose = operation.op === 'copy_range' && operation.transpose
    return {
      startRow: target.startRow,
      endRow: target.startRow + (transpose ? columns : rows),
      startColumn: target.startColumn,
      endColumn: target.startColumn + (transpose ? rows : columns),
    }
  }
  return target
}

/** The source cell a copy_range writes to the target cell `offset` rows and
 * columns from its top-left corner (swapped by transpose). */
export function copySourceOffset(
  operation: Pick<Copy, 'transpose'>,
  rowOffset: number,
  columnOffset: number,
): { row: number; column: number } {
  return operation.transpose
    ? { row: columnOffset, column: rowOffset }
    : { row: rowOffset, column: columnOffset }
}

export function validateCopyRange(operation: Copy, maxCells: number): void {
  const source = parseRange(operation.source)
  if (rangeCellCount(source) > maxCells) {
    throw new Error(
      `${operation.op} source covers more than ${maxCells.toLocaleString('en-US')} cells — copy it in several blocks.`,
    )
  }
  const rawTarget = parseRange(operation.target)
  const target = copyTargetBounds(operation)
  const rows = source.endRow - source.startRow
  const columns = source.endColumn - source.startColumn
  if (
    rangeCellCount(rawTarget) !== 1 &&
    (target.endRow - target.startRow !== (operation.transpose ? columns : rows) ||
      target.endColumn - target.startColumn !== (operation.transpose ? rows : columns))
  ) {
    throw new Error(
      `${operation.op} target ${operation.target} does not match the ${operation.transpose ? 'transposed ' : ''}source's size — pass just the destination's top-left cell (e.g. "H1"), or a range exactly the size of ${operation.source}${operation.transpose ? ' with rows and columns swapped' : ''}.`,
    )
  }
  if (
    operation.filterColumn !== undefined &&
    (operation.transpose || operation.paste === 'formats')
  ) {
    throw new Error(
      'A filtered copy_range extracts rows as values — it cannot transpose or paste formats; copy the extracted rows in a second operation.',
    )
  }
  const sameSheet =
    operation.sourceSheetId === undefined || operation.sourceSheetId === operation.sheetId
  if (
    operation.op !== 'move_range' &&
    sameSheet &&
    source.startRow <= target.endRow &&
    source.endRow >= target.startRow &&
    source.startColumn <= target.endColumn &&
    source.endColumn >= target.startColumn
  ) {
    throw new Error(
      'copy_range source and target overlap — choose a destination outside the source block (to shift data by whole rows/columns, use insert_rows/insert_cols instead).',
    )
  }
  if ((operation.filterColumn === undefined) !== (operation.filterValues === undefined)) {
    throw new Error('copy_range filterColumn and filterValues must be provided together.')
  }
  if (operation.filterColumn !== undefined) {
    const filterColumn = columnIndex(operation.filterColumn)
    if (filterColumn < source.startColumn || filterColumn > source.endColumn) {
      throw new Error(
        `copy_range filterColumn ${operation.filterColumn} lies outside the source range ${operation.source} — it must be one of the source's own columns.`,
      )
    }
    if (rangeCellCount(rawTarget) !== 1) {
      throw new Error(
        'A filtered copy_range does not know its height in advance — pass just the destination top-left cell as target.',
      )
    }
  }
}
