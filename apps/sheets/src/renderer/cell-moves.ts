// SPDX-License-Identifier: Apache-2.0
// What moved in a CSV or TSV since it opened, so that csv-source.ts writes a moved cell as the
// file had it (docs/spec/editors/spreadsheet.md, CSV and TSV Save).
import type { IRange } from '@univerjs/core'
import { MOVE_ROWS_MUTATION, REORDER_RANGE_MUTATION, ROW_COLUMN_MUTATIONS } from './app-constants'
import type { CellMove } from './edit-journal'

export interface CellMoveParams {
  range?: IRange
  order?: Record<number, number>
  sourceRange?: IRange
  targetRange?: IRange
}

/** What a mutation moves; undefined for any other, and for one that moves nothing. */
export function cellMoveOf(id: string, params: CellMoveParams): CellMove | undefined {
  const { range, order, sourceRange, targetRange } = params
  if (id === REORDER_RANGE_MUTATION) {
    if (!range || !order) return undefined
    const { startRow, endRow } = range
    const from = Int32Array.from(
      { length: endRow - startRow + 1 },
      (_, at) => order[startRow + at] ?? startRow + at,
    )
    return { kind: 'sort', range, from }
  }
  if (id === MOVE_ROWS_MUTATION) {
    if (!sourceRange || !targetRange) return undefined
    const index = sourceRange.startRow
    const count = sourceRange.endRow - index + 1
    const before = targetRange.startRow
    if (count <= 0 || (before >= index && before <= index + count)) return undefined
    return { kind: 'move-rows', index, count, before }
  }
  const rowColumn = ROW_COLUMN_MUTATIONS[id]
  if (!rowColumn || !range) return undefined
  const [index, end] =
    rowColumn.axis === 'row' ? [range.startRow, range.endRow] : [range.startColumn, range.endColumn]
  return end < index ? undefined : { kind: rowColumn.kind, index, count: end - index + 1 }
}

export function recordCellMove(
  journal: Map<string, CellMove[]>,
  sheetId: string,
  move: CellMove,
): void {
  const moves = journal.get(sheetId) ?? []
  journal.set(sheetId, moves)
  const last = moves.at(-1)
  const undoesDelete =
    last !== undefined &&
    ((last.kind === 'remove-rows' && move.kind === 'insert-rows') ||
      (last.kind === 'remove-cols' && move.kind === 'insert-cols')) &&
    last.index === move.index &&
    last.count === move.count
  // the lines are the file's own again, not new ones
  if (undoesDelete) moves.pop()
  else moves.push(move)
}
