// SPDX-License-Identifier: Apache-2.0
// The changes of a save that move cells, as the shared shifter (move-references.ts) takes them.
import { parseRange } from '../domain/cell-address'
import type { SheetStructuralOps } from '../gateway/xlsx-gateway'
import type { StructuralOp } from '../gateway/xlsx-structure'
import type { Growth } from './grow-references'
import {
  areaText,
  cellMover,
  moveRange,
  moveRanges,
  type Area,
  type Move,
  type MoveAxis,
} from './move-references'

/** The name of a sheet that is deleted after its cells moved to another one: by then a new or
 *  renamed sheet may have its own. '?' is never legal in a name. */
export const REMOVED_SHEET = 'GladOffice?removed?'

/** Cells that move by themselves, not with whole rows or columns: the save takes the file's own
 *  cells along (move-cells.ts). */
export type CellMoveOp =
  | {
      readonly kind: 'copy-rules'
      readonly from: Area
      readonly to: Area
      readonly toSheet: string
      readonly transpose: boolean
    }
  /** a drag or a cut and paste; `to` has the size of `from`. `toSheet` when the block leaves the
   *  sheet; `into`: the sheets that get its cells when that is not just `toSheet` (copies made of
   *  either sheet afterwards) */
  | {
      readonly kind: 'move-range'
      readonly strict?: boolean | undefined
      readonly from: Area
      readonly to: Area
      readonly toSheet?: string | undefined
      readonly locals?: readonly string[] | undefined
      readonly into?: readonly string[] | undefined
    }
  | {
      readonly kind: 'insert-cells' | 'delete-cells'
      readonly axis: MoveAxis
      readonly area: Area
    }
  /** `rows[i]` is the row whose cells now stand in `area.startRow + i` */
  | { readonly kind: 'sort-rows'; readonly area: Area; readonly rows: readonly number[] }
  /** no cell moves, but references to the whole columns of a table grow with it */
  | Growth

const CELL_MOVES = new Set([
  'copy-rules',
  'move-range',
  'insert-cells',
  'delete-cells',
  'sort-rows',
  'grow',
])
export const isCellMove = (op: { readonly kind: string }): op is CellMoveOp =>
  CELL_MOVES.has(op.kind)

/** Whole rows or columns move; sizes, merges, hiding and outlines move no cell. */
export const isLineMove = (op: { readonly kind: string }): boolean =>
  /^(insert|remove|move)-(rows|cols)$/.test(op.kind)

/** The area a pivot reads, as its file writes it, after `ops` on its sheet: rows and columns put in
 *  or taken out move it, cells that move by themselves do not. */
export const pivotSourceAfter = (ref: string, ops: readonly StructuralOp[]): string =>
  ops.reduce(
    (area, op) =>
      (/^(insert|remove)-(rows|cols)$/.test(op.kind) && moveRange(area, '', moveOf(op, '')!)) ||
      area,
    ref,
  )

/** The operations in runs of one sheet, each move of cells in a run of its own. */
export function runsOf(
  sheets: readonly SheetStructuralOps[],
): { sheetName: string; ops: [StructuralOp, ...StructuralOp[]] }[] {
  const runs: ReturnType<typeof runsOf> = []
  for (const { sheetName, ops } of sheets)
    for (const op of ops) {
      const last = runs.at(-1)
      if (last?.sheetName === sheetName && !isCellMove(op) && !isCellMove(last.ops[0]))
        last.ops.push(op)
      else runs.push({ sheetName, ops: [op] })
    }
  return runs
}

/** The sheets whose cells the operations take away or put down. */
export const sheetsOf = ({ sheetName, ops }: SheetStructuralOps): string[] => [
  sheetName,
  ...ops.flatMap((op) =>
    op.kind === 'copy-rules'
      ? [op.toSheet]
      : op.kind === 'move-range'
        ? (op.into ?? (op.toSheet ? [op.toSheet] : []))
        : [],
  ),
]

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
        strict: op.strict,
        sheet,
        from: op.from,
        toSheet: op.toSheet ?? sheet,
        locals: op.locals,
        toRow: op.to.startRow,
        toColumn: op.to.startColumn,
      }
    case 'insert-cells':
    case 'delete-cells':
      return { kind: op.kind, sheet, axis: op.axis, area: op.area }
    case 'sort-rows':
      return { kind: 'sort', sheet, area: op.area, rows: op.rows }
    case 'grow':
      return { ...op, sheet }
    default:
      return null
  }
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

/** Whether cells that move by themselves take all of the table along; else it stays, as on screen. */
function goesWhole(table: Area, move: Move): boolean {
  const to = moveRange(areaText(table), '', move)
  const area = to === null ? null : parseRange(to)
  return (
    area !== null &&
    area.endRow - area.startRow === table.endRow - table.startRow &&
    area.endColumn - area.startColumn === table.endColumn - table.startColumn
  )
}

/// Where a file range lands after the journaled ops, by the rule shiftTablePart
/// applies to a table's ref at save (interior inserts grow it, deletes shrink
/// it); null when it is deleted outright.
export function shiftCellArea(area: Area, ops: readonly StructuralOp[]): Area | null {
  let now: Area | null = area
  for (const op of ops) {
    const move = moveOf(op, '')
    if (!now || !move || (isCellMove(op) && !goesWhole(now, move))) continue
    const ref = moveRange(areaText(now), '', move)
    now = ref === null ? null : parseRange(ref)
  }
  return now
}
