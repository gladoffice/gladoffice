// SPDX-License-Identifier: Apache-2.0
// The changes of a save that move cells, as the shared shifter (move-references.ts) takes them.
import { columnLabel, parseRange } from '../domain/cell-address'
import type { StructuralOp } from '../gateway/xlsx-structure'
import { cellMover, moveRanges, type Area, type Move } from './move-references'

/** A block of cells moved on its sheet: a drag, a cut and paste, cells inserted or deleted. The
 *  moved cells and their formulas are cell edits of the save. */
export interface RangeMove {
  readonly kind: 'move-range'
  readonly from: Area
  /** the same size as `from` */
  readonly to: Area
}

/** The move an op of `sheet` makes; null for one that moves no cell (a size, a merge). */
export function moveOf(op: StructuralOp, sheet: string): Move | null {
  switch (op.kind) {
    case 'insert-rows':
    case 'insert-cols':
    case 'remove-rows':
    case 'remove-cols':
      return {
        kind: op.kind.startsWith('insert') ? 'insert' : 'delete',
        axis: op.kind.endsWith('rows') ? 'row' : 'column',
        sheet,
        at: op.index,
        count: op.count,
      }
    case 'move-rows':
      return {
        kind: 'reorder',
        axis: 'row',
        sheet,
        from: op.index,
        count: op.count,
        before: op.before,
      }
    case 'move-range':
      return {
        kind: 'block',
        sheet,
        from: op.from,
        toSheet: sheet,
        toRow: op.to.startRow,
        toColumn: op.to.startColumn,
      }
    default:
      return null
  }
}

export function areaText({ startRow, endRow, startColumn, endColumn }: Area): string {
  const start = `${columnLabel(startColumn)}${startRow + 1}`
  const end = `${columnLabel(endColumn)}${endRow + 1}`
  return start === end ? start : `${start}:${end}`
}

/** Ranges that say which cells may be edited: after dragged rows they cover the same cells and
 *  no other, so one that is torn becomes several. */
export function moveExactRanges(refs: string, sheet: string, move: Move): string | null {
  if (move.kind !== 'reorder' || move.axis !== 'row' || move.sheet !== sheet)
    return moveRanges(refs, sheet, move)
  const to = cellMover(sheet, move)
  const { from, count, before } = move
  return refs.replace(/\S+/g, (ref) => {
    let area: Area
    try {
      area = parseRange(ref.replaceAll('$', ''))
    } catch {
      return ref
    }
    const starts = [area.startRow, from, from + count, before]
      .filter((row, at) => at === 0 || (row > area.startRow && row <= area.endRow))
      .sort((a, b) => a - b)
    const pieces = starts
      .map((row, at) => {
        const startRow = to(row, 0)!.row
        const length = (starts[at + 1] ?? area.endRow + 1) - row
        return { ...area, startRow, endRow: startRow + length - 1 }
      })
      .sort((a, b) => a.startRow - b.startRow)
    const joined: { startRow: number; endRow: number }[] = []
    for (const piece of pieces) {
      const last = joined.at(-1)
      if (last?.endRow === piece.startRow - 1) last.endRow = piece.endRow
      else joined.push(piece)
    }
    if (joined.length === 1 && joined[0]!.startRow === area.startRow) return ref
    return joined.map((piece) => areaText({ ...area, ...piece })).join(' ')
  })
}
