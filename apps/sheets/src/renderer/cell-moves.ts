// SPDX-License-Identifier: Apache-2.0
// What a mutation does to whole rows and columns, as the edit journal records it.
import type { IRange } from '@univerjs/core'
import { MOVE_ROWS_MUTATION, ROW_COLUMN_MUTATIONS } from './app-constants'
import type { StructuralJournalOp } from './edit-journal'

export interface CellMoveParams {
  range?: IRange
  sourceRange?: IRange
  targetRange?: IRange
}

/** What a mutation moves; undefined for any other, and for one that moves nothing. */
export function cellMoveOf(
  id: string,
  { range, sourceRange, targetRange }: CellMoveParams,
): Extract<StructuralJournalOp, { index: number }> | undefined {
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
