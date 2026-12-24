// SPDX-License-Identifier: Apache-2.0
// A block of cells moved on its sheet: its links and the chart ranges inside it follow on
// the screen, and the move is one operation of the save, which does the same in the file
// (docs/spec/editors/spreadsheet.md, Moved blocks).
import { sayStructure } from './journal-places'
import {
  moveArea,
  moveReferences,
  type MovedBlock,
  type RangeMove,
} from '@gladoffice/xlsx-gateway/glad/xlsx-move-range'
import type { StructuralJournalOp } from './edit-journal'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { editChartRefs } from './workbook-ops'

/** what a move did, for its Undo: the chart references it moved, the links it covered */
interface Traces {
  readonly refs: ReadonlySet<string>
  readonly covered: readonly (() => void)[]
}
const traces = new WeakMap<StructuralJournalOp, Traces>()

/** without what else a Univer range carries */
const bare = ({ startRow, endRow, startColumn, endColumn }: MovedBlock): MovedBlock => ({
  startRow,
  endRow,
  startColumn,
  endColumn,
})
const same = (a: MovedBlock, b: MovedBlock) => JSON.stringify(bare(a)) === JSON.stringify(bare(b))

/** A `row:column` key after the moves among `ops`; undefined when a block covered its cell. */
export function moveCellKey(key: string, ops: readonly StructuralJournalOp[]): string | undefined {
  const [row, column] = key.split(':').map(Number) as [number, number]
  let cell: MovedBlock | null = {
    startRow: row,
    endRow: row,
    startColumn: column,
    endColumn: column,
  }
  for (const op of ops) if (op.kind === 'move-range') cell = cell && moveArea(cell, op)
  return cell ? `${cell.startRow}:${cell.startColumn}` : undefined
}

export function recordRangeMove(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  from: MovedBlock,
  to: MovedBlock,
  undoing: boolean,
): void {
  // a whole row or column may come without its bounds
  if (![from, to].every((area) => Object.values(bare(area)).every(Number.isInteger))) return
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
  if (!sheet) return
  const { structuralOps, hyperlinks } = state.editJournal
  const ops = [...(structuralOps.get(sheetId) ?? [])]
  const move: RangeMove = { kind: 'move-range', from: bare(from), to: bare(to) }
  // Undo is the move back; sizes and merges recorded in between do not hide the first one
  const at = ops.map((op) => 'index' in op || op.kind === 'move-range').lastIndexOf(true)
  const last = ops[at]
  const undone =
    undoing && last?.kind === 'move-range' && same(last.from, to) && same(last.to, from)
      ? traces.get(last)
      : undefined
  if (undone) ops.splice(at, 1)
  else ops.push(move)
  if (ops.length > 0) structuralOps.set(sheetId, ops)
  else structuralOps.delete(sheetId)
  sayStructure(state.editJournal, sheetId, move)

  const refs = new Set<string>()
  editChartRefs(state, (ref, key) => {
    const moved =
      undone && !undone.refs.has(key) ? ref : moveReferences(ref, sheet.getSheetName(), move)
    if (moved !== ref) refs.add(key)
    return moved
  })
  const covered: (() => void)[] = []
  // inserted or deleted rows give the journal a new map, so Undo looks it up again
  const moveKeys = <T>(current: () => Map<string, T> | undefined): void => {
    const links = current()
    const entries = [...(links ?? [])]
    links?.clear()
    for (const [key, target] of entries) {
      const cell = moveCellKey(key, [move])
      if (cell === undefined) covered.push(() => current()?.set(key, target))
      else links?.set(cell, target)
    }
  }
  moveKeys(() => state.hyperlinkTargets.get(sheetId))
  moveKeys(() => hyperlinks.get(sheetId))
  undone?.covered.forEach((restore) => restore())
  traces.set(move, { refs, covered })
}
