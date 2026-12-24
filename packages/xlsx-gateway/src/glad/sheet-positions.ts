// SPDX-License-Identifier: Apache-2.0
// The changes of a save that move cells, as the shared shifter (move-references.ts) takes them.
import type { StructuralOp } from '../gateway/xlsx-structure'
import type { Move } from './move-references'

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
