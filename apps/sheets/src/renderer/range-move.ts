// SPDX-License-Identifier: Apache-2.0
// A block of cells moved on its sheet: its links and the chart ranges inside it follow on
// the screen, and the move is one operation of the save, which does the same in the file
// (docs/spec/editors/spreadsheet.md, Moved blocks).
import { cellMover, moveFormula, type Area } from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveOf, type RangeMove } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { shiftCellArea } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { updateTableAdd, type StructuralJournalOp } from './edit-journal'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { targetAfter } from './moved-file-state'
import { editChartRefs } from './workbook-ops'

/** what a move did, for its Undo: the chart references and tables it moved, the links it covered */
interface Traces {
  readonly refs: ReadonlySet<string>
  readonly covered: readonly (() => void)[]
}
const traces = new WeakMap<StructuralJournalOp, Traces>()

/** without what else a Univer range carries */
const bare = ({ startRow, endRow, startColumn, endColumn }: Area): Area => ({
  startRow,
  endRow,
  startColumn,
  endColumn,
})
const same = (a: Area, b: Area) => JSON.stringify(bare(a)) === JSON.stringify(bare(b))

/** A `row:column` key after the moves among `ops`; undefined when a block covered its cell. */
export function moveCellKey(key: string, ops: readonly StructuralJournalOp[]): string | undefined {
  const [row, column] = key.split(':').map(Number) as [number, number]
  let cell: { row: number; column: number } | null = { row, column }
  for (const op of ops)
    if (op.kind === 'move-range')
      cell = cell && cellMover('', moveOf(op, '')!)(cell.row, cell.column)
  return cell ? `${cell.row}:${cell.column}` : undefined
}

export function recordRangeMove(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  from: Area,
  to: Area,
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

  const refs = new Set<string>()
  const block = moveOf(move, sheet.getSheetName())!
  editChartRefs(state, (ref, key) => {
    const moved = undone && !undone.refs.has(key) ? ref : moveFormula(ref, '', block)
    if (moved !== ref) refs.add(key)
    return moved
  })
  // a table made in this session is written where it stands at the save
  for (const table of state.editJournal.tableAdds) {
    const area = shiftCellArea(table.area, [move])!
    if (table.sheetId !== sheetId || same(area, table.area)) continue
    if (undone && !undone.refs.has(table.name)) continue
    refs.add(table.name)
    updateTableAdd(state.editJournal, sheetId, table.name, { area })
  }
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
  for (const sheets of [state.hyperlinkTargets, hyperlinks] as Map<string, Map<string, string>>[])
    for (const [id, links] of sheets)
      for (const [key, target] of links)
        links.set(key, targetAfter(target, id === sheetId ? sheet.getSheetName() : '', block))
  undone?.covered.forEach((restore) => restore())
  traces.set(move, { refs, covered })
}
