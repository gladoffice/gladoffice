// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The edit journal's structural ops: inserted, deleted and moved rows and columns, and the visuals they shift (edit-journal.ts).
import { keptSizes } from './visual-state'
import type { WorkbookTableAdd, WorkbookVisualObject } from '../shared/desktop-api'
import type { ChartSeriesVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { shiftCellArea } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { moveFormula, type Move } from '@gladoffice/xlsx-gateway/glad/move-references'
import { isCellMove, moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import {
  recordSetRangeValues,
  type JournalBulkConstantFill,
  type StructuralJournalOp,
  type EditJournal,
} from './edit-journal'
import {
  asLasting,
  isStill,
  lasts,
  moveEntries,
  pushOperation,
  removeStructuralOp,
  type MovedEntries,
  type SheetNames,
} from './edit-journal-moves'

/// What inserting, deleting or moving rows or columns did, for its Undo.
export interface LineMove {
  /// what a delete took out
  readonly fills: JournalBulkConstantFill[]
  readonly breaks: number[]
  readonly cutTables: string[]
  readonly print: Partial<Record<'printArea' | 'printTitles', { had: string; left: string | null }>>
  /// anchors, chart references and the like by item: as they were, and as the move left them
  readonly shifted: Map<string, { readonly had: unknown; readonly left: unknown }>
  entries?: MovedEntries
}
/// The records that a run of an operation writes, or, as an Undo, reads.
interface LineRecords {
  readonly gone?: LineMove | undefined
  readonly back?: LineMove | undefined
}
export const lineRecords = new WeakMap<StructuralJournalOp, LineRecords>()

/// The record of the operation that an Undo takes back: the last of its step that is left. Found
/// by the mutation, as the list of operations does not have those that cancelled each other.
function takeLineMove({ step, lineMoves }: EditJournal): LineMove | undefined {
  const by = [...(step?.undone ?? [0])].reverse().find((mutation) => lineMoves.has(mutation))
  const record = by === undefined ? undefined : lineMoves.get(by)
  if (by !== undefined) lineMoves.delete(by)
  return record
}

interface RowColumnShift extends LineRecords {
  readonly axis: 'row' | 'column'
  readonly removing: boolean
  readonly index: number
  readonly count: number
  /// Present for whole-row moves: the two adjacent blocks that swap places.
  readonly swap?: SwapSpans
}

/// `move(value)`, or for an Undo the value from before the operation, unless it changed since.
function shiftOrRestore<T>(shift: RowColumnShift, key: string, value: T, move: (value: T) => T): T {
  const kept = shift.back?.shifted.get(key)
  if (kept && isStill(kept.left, value)) return kept.had as T
  const left = move(value)
  const size = keptSizes.get(value as object)
  if (size) keptSizes.set(left as object, size)
  shift.gone?.shifted.set(key, { had: value, left })
  return left
}

/** `move(value)` for something of the session that `op` moves; an Undo gives back what it was. */
export function movedWith<T>(
  op: StructuralJournalOp,
  key: string,
  value: T,
  move: (value: T) => T,
): T {
  return 'index' in op ? shiftOrRestore(toRowColumnShift(op), key, value, move) : value
}

interface SwapSpans {
  readonly first: { readonly start: number; readonly end: number }
  readonly second: { readonly start: number; readonly end: number }
}

/// A move as two adjacent index blocks swapping places (same model as the
/// gateway's save-side transform).
export function toSwapSpans(op: { index: number; count: number; before: number }): SwapSpans {
  return op.before > op.index
    ? {
        first: { start: op.index, end: op.index + op.count - 1 },
        second: { start: op.index + op.count, end: op.before - 1 },
      }
    : {
        first: { start: op.before, end: op.index - 1 },
        second: { start: op.index, end: op.index + op.count - 1 },
      }
}

export function swapPosition(position: number, swap: SwapSpans): number {
  if (position >= swap.first.start && position <= swap.first.end) {
    return position + (swap.second.end - swap.second.start + 1)
  }
  if (position >= swap.second.start && position <= swap.second.end) {
    return position - (swap.first.end - swap.first.start + 1)
  }
  return position
}

type RowColumnOp = Extract<StructuralJournalOp, { index: number }>

function toRowColumnShift(op: RowColumnOp): RowColumnShift {
  return {
    ...lineRecords.get(op),
    axis: op.kind === 'insert-cols' || op.kind === 'remove-cols' ? 'column' : 'row',
    removing: op.kind === 'remove-rows' || op.kind === 'remove-cols',
    index: op.index,
    count: op.count,
    ...(op.kind === 'move-rows'
      ? { swap: toSwapSpans({ index: op.index, count: op.count, before: op.before }) }
      : {}),
  }
}

/// Same clamping the save-side drawing shift applies: marks inside a removed
/// span collapse onto its start (offset reset to 0).
function moveAnchorMark(
  position: number,
  shift: RowColumnShift,
): { position: number; clamped: boolean } {
  if (shift.removing) {
    if (position >= shift.index + shift.count) {
      return { position: position - shift.count, clamped: false }
    }
    if (position >= shift.index) return { position: shift.index, clamped: true }
    return { position, clamped: false }
  }
  return {
    position: position >= shift.index ? position + shift.count : position,
    clamped: false,
  }
}

function shiftVisualAnchor(
  anchor: WorkbookVisualObject['anchor'],
  shift: RowColumnShift,
): WorkbookVisualObject['anchor'] {
  if (shift.swap) {
    // Judged as a pair: only anchors fully inside one swapped block move;
    // anchors outside or spanning the blocks stay, straddles stay untouched
    // (the session visual just keeps its screen position).
    const fromRow = anchor.fromRow
    const toRow = anchor.toRow
    const { first, second } = shift.swap
    const inside = (span: { start: number; end: number }): boolean =>
      fromRow >= span.start && toRow <= span.end
    if (!inside(first) && !inside(second)) return anchor
    const mappedFrom = swapPosition(fromRow, shift.swap)
    return { ...anchor, fromRow: mappedFrom, toRow: mappedFrom + (toRow - fromRow) }
  }
  const from = moveAnchorMark(shift.axis === 'row' ? anchor.fromRow : anchor.fromColumn, shift)
  const to = moveAnchorMark(shift.axis === 'row' ? anchor.toRow : anchor.toColumn, shift)
  return shift.axis === 'row'
    ? {
        ...anchor,
        fromRow: from.position,
        toRow: to.position,
        fromRowOffset: from.clamped ? 0 : anchor.fromRowOffset,
        toRowOffset: to.clamped ? 0 : anchor.toRowOffset,
      }
    : {
        ...anchor,
        fromColumn: from.position,
        toColumn: to.position,
        fromColumnOffset: from.clamped ? 0 : anchor.fromColumnOffset,
        toColumnOffset: to.clamped ? 0 : anchor.toColumnOffset,
      }
}

const refs = ['nameRef', 'valuesRef', 'categoriesRef'] as const

export const mapSeriesRefs =
  (chart: string, change: (ref: string | undefined, key: string) => string | undefined) =>
  <T extends Pick<ChartSeriesVisualState, (typeof refs)[number] | 'errorBars' | 'bubbles'>>(
    entry: T,
    at: number,
  ) => {
    const next = { ...entry }
    for (const field of refs) {
      const moved = change(entry[field], `${chart}:${at}:${field}`)
      if (moved === undefined) delete next[field]
      else next[field] = moved
    }
    if (entry.errorBars)
      next.errorBars = entry.errorBars.map((bars, index) => ({
        ...bars,
        plusRef: change(bars.plusRef, `${chart}:${at}:plus${index}`),
        minusRef: change(bars.minusRef, `${chart}:${at}:minus${index}`),
      }))
    if (entry.bubbles) {
      const sizesRef = change(entry.bubbles.sizesRef, `${chart}:${at}:sizes`)
      next.bubbles = { ...entry.bubbles, sizesRef }
    }
    return next
  }

/// A destroyed reference drops so the save falls back to literal values.
function shiftSeries(chart: string, move: Move, shift: RowColumnShift) {
  return mapSeriesRefs(chart, (ref, key) =>
    shiftOrRestore(shift, key, ref, () => {
      const goes = ref && moveFormula(ref, '', move)
      return goes?.includes('#REF!') ? undefined : goes
    }),
  )
}

/// Shifts one visual's anchor (own sheet) and chart references (matched by
/// sheet name) into the post-operation coordinate space. Also used on the
/// in-memory file visuals so the preview and live sync track the new space.
export function shiftVisualForStructuralOp(
  visual: WorkbookVisualObject,
  sheetId: string,
  sheetName: string | undefined,
  op: StructuralJournalOp,
): WorkbookVisualObject {
  if (!('index' in op)) return visual
  const shift = toRowColumnShift(op)
  const move = sheetName === undefined ? null : moveOf(op, sheetName)
  const anchor =
    visual.sheetId === sheetId
      ? shiftOrRestore(shift, visual.id, visual.anchor, (at) => shiftVisualAnchor(at, shift))
      : visual.anchor
  const chart =
    visual.chart === undefined || move === null
      ? visual.chart
      : {
          ...visual.chart,
          series: visual.chart.series.map(shiftSeries(visual.id, move, shift)),
        }
  return { ...visual, anchor, ...(chart === undefined ? {} : { chart }) }
}

/// Records a row/column insert/removal and shifts existing cell entries into
/// the new coordinate space (entries inside a removed range are dropped).
/// `sheetName` (the edited sheet's name) additionally shifts chart series
/// references held in the journal.
/** The mutation that gave rows or columns a size, or hid or showed them (mutationNumber). */
const madeBy = new WeakMap<StructuralJournalOp, number>()

/** Records the size or visibility that the mutation under way gives rows or columns. */
export function recordLines(journal: EditJournal, sheetId: string, op: StructuralJournalOp): void {
  if (journal.step) madeBy.set(op, journal.step.mutation)
  recordStructuralOp(journal, sheetId, op)
}

/** An Undo leaves the save what it had before the step: the grid knows a size, but not whether
 *  the file fixed it, or had it at all. */
export function undoLines(journal: EditJournal, sheetId: string): void {
  for (const op of [...(journal.structuralOps.get(sheetId) ?? [])])
    if (journal.step?.undone.includes(madeBy.get(op) ?? 0)) removeStructuralOp(journal, sheetId, op)
}

/** `op`, which gives cells a merge or lines a size, after `shift`; null when they are deleted. */
function alongWith(shift: RowColumnOp, op: StructuralJournalOp): StructuralJournalOp | null {
  if ('range' in op) {
    const range = shiftCellArea(op.range, [shift])
    return range && { ...op, range }
  }
  const isRow = /row/.test(op.kind)
  if (!('start' in op) || isRow !== /row/.test(shift.kind)) return op
  const { start, end } = op
  const area = shiftCellArea(
    isRow
      ? { startRow: start, endRow: end, startColumn: 0, endColumn: 0 }
      : { startRow: 0, endRow: 0, startColumn: start, endColumn: end },
    [shift],
  )
  if (!area) return null
  return isRow
    ? { ...op, start: area.startRow, end: area.endRow }
    : { ...op, start: area.startColumn, end: area.endColumn }
}

const ofRows = (op: StructuralJournalOp): boolean => op.kind.includes('row')

/// The index of the newest row or column op if `op` is its exact inverse, else -1. `perAxis`: the
/// newest on the axis of `op`, as the Undo of a paste past both ends of the grid takes the rows out
/// before the columns, in the order it added them.
function inverseAt(
  ops: readonly StructuralJournalOp[],
  op: StructuralJournalOp,
  perAxis = false,
): number {
  let at = ops.length - 1
  while (at >= 0 && (!('index' in ops[at]!) || (perAxis && ofRows(ops[at]!) !== ofRows(op))))
    at -= 1
  const past = ops[at]
  if (!past || !('index' in past) || !('index' in op) || past.count !== op.count) return -1
  if (past.kind === 'move-rows' && op.kind === 'move-rows') {
    const down = past.before > past.index
    return op.index === (down ? past.before - past.count : past.before) &&
      op.before === (down ? past.index : past.index + past.count)
      ? at
      : -1
  }
  const [does, axis] = op.kind.split('-')
  if (does === 'move') return -1
  const inverse = `${does === 'insert' ? 'remove' : 'insert'}-${axis}`
  return past.kind === inverse && past.index === op.index ? at : -1
}

/// The tables made in this session follow inserted and deleted lines as those of the file do.
/// One that loses its header row or its last data row is a table no more, and its other cells stay.
function shiftTableAdds(journal: EditJournal, sheetId: string, op: RowColumnOp): void {
  const shift = toRowColumnShift(op)
  const { axis, removing, index, count } = shift
  const move = (table: WorkbookTableAdd): WorkbookTableAdd | null => {
    const { startRow, startColumn } = table.area
    const headless = axis === 'row' && removing && index <= startRow && startRow < index + count
    const area = headless ? null : shiftCellArea(table.area, [op])
    if (!area || area.endRow === area.startRow) return null
    const columnNames = [...table.columnNames]
    const at = index - startColumn
    if (axis === 'column' && removing)
      columnNames.splice(Math.max(at, 0), at + count - Math.max(at, 0))
    else if (axis === 'column' && at > 0 && at < columnNames.length) {
      const taken = new Set(columnNames.map((name) => name.toLowerCase()))
      const header: Record<number, { v: string }> = {}
      for (let n = 1, added = 0; added < count; n += 1) {
        if (taken.has(`column${n}`)) continue
        header[index + added] = { v: `Column${n}` }
        columnNames.splice(at + added, 0, `Column${n}`)
        added += 1
      }
      // Excel repairs a table whose header cell is not its column's name
      recordSetRangeValues(journal, sheetId, { [startRow]: header })
    }
    return { ...table, area, columnNames }
  }
  const tables = journal.tableAdds.map((table) =>
    table.sheetId === sheetId
      ? shiftOrRestore<WorkbookTableAdd | null>(shift, `table:${table.name}`, table, (was) =>
          move(was!),
        )
      : table,
  )
  for (const [key, { had, left }] of shift.back?.shifted ?? [])
    if (key.startsWith('table:') && left === null) tables.push(had as WorkbookTableAdd)
  journal.tableAdds.splice(0, Infinity, ...tables.filter((table) => table !== null))
}

/// True for the Undo of a delete: the journal has the edits of the deleted lines back, and
/// the cells the rest of the undo step writes are the file's.
export function recordStructuralOp(
  journal: EditJournal,
  sheetId: string,
  op: StructuralJournalOp,
  sheetName?: string,
  undoing = false,
  names: SheetNames = new Map([[sheetId, sheetName ?? '']]),
): boolean {
  const ops = journal.structuralOps.get(sheetId) ?? []
  // Undo runs the exact inverse of the newest row or column op, and whatever was recorded
  // after that op has been undone too, but for what the history dropped: the list goes back to
  // where it stood before it.
  // By hand only a delete right after its insert does the same, so that an insert the save
  // refuses can be cleared; not where the same lines had been deleted before, as Undo would
  // then take the blank ones for those.
  const at = inverseAt(ops, op, undoing)
  const past = ops[at]
  const later = ops.slice(at + 1).filter((one) => lasts(one) || 'index' in one)
  const cancels =
    past !== undefined &&
    ((undoing && !later.some(isCellMove)) ||
      (at === ops.length - 1 &&
        !op.kind.startsWith('insert') &&
        inverseAt(ops.slice(0, at), past) === -1))
  if (cancels) {
    ops.length = at
    if (ops.length === 0) journal.structuralOps.delete(sheetId)
    for (const one of later) {
      const moved = alongWith(op as RowColumnOp, one)
      if (moved) pushOperation(journal, sheetId, lasts(one) ? asLasting(moved) : moved)
    }
  } else pushOperation(journal, sheetId, op)

  // Merges don't move cells; covered-cell clears arrive as value mutations.
  // (`in` narrowing: TS doesn't compose `||` checks on multi-literal kinds.)
  if (!('index' in op)) return false
  const rowColumnOp = op
  const axis = op.kind === 'insert-cols' || op.kind === 'remove-cols' ? 'column' : 'row'
  const removing = op.kind === 'remove-rows' || op.kind === 'remove-cols'
  const swap = rowColumnOp.kind === 'move-rows' ? toSwapSpans(rowColumnOp) : null
  const back = undoing ? takeLineMove(journal) : undefined
  const gone: LineMove | undefined = undoing
    ? undefined
    : { fills: [], breaks: [], cutTables: [], print: {}, shifted: new Map() }
  lineRecords.set(op, { gone, back })
  if (gone) journal.lineMoves.set(journal.step?.mutation ?? 0, gone)
  const movePosition = (position: number): number | null => {
    const { index, count } = rowColumnOp
    if (swap) return swapPosition(position, swap)
    if (removing) {
      if (position >= index && position < index + count) return null
      return position >= index + count ? position - count : position
    }
    return position >= index ? position + count : position
  }
  const entries = moveEntries(journal, names, moveOf(op, sheetName ?? '')!, back?.entries)
  if (gone) gone.entries = entries
  const fills = journal.bulkConstantFills.get(sheetId) ?? []
  if (fills.length > 0 || back) {
    const shiftedFills = [...(back?.fills ?? [])]
    for (const fill of fills) {
      const start = axis === 'row' ? fill.startRow : fill.startColumn
      const end = axis === 'row' ? fill.endRow : fill.endColumn
      const from = Math.max(start, rowColumnOp.index)
      const to = Math.min(end, rowColumnOp.index + rowColumnOp.count - 1)
      if (removing && from <= to)
        gone?.fills.push(
          axis === 'row'
            ? { ...fill, startRow: from, endRow: to }
            : { ...fill, startColumn: from, endColumn: to },
        )
      let segmentStart: number | null = null
      let segmentEnd: number | null = null
      const flush = () => {
        if (segmentStart === null || segmentEnd === null) return
        shiftedFills.push(
          axis === 'row'
            ? { ...fill, startRow: segmentStart, endRow: segmentEnd }
            : { ...fill, startColumn: segmentStart, endColumn: segmentEnd },
        )
        segmentStart = null
        segmentEnd = null
      }
      for (let position = start; position <= end; position += 1) {
        const moved = movePosition(position)
        if (moved === null) {
          flush()
          continue
        }
        if (segmentStart === null || segmentEnd === null) {
          segmentStart = moved
          segmentEnd = moved
        } else if (moved === segmentEnd + 1) {
          segmentEnd = moved
        } else {
          flush()
          segmentStart = moved
          segmentEnd = moved
        }
      }
      flush()
    }
    if (shiftedFills.length > 0) journal.bulkConstantFills.set(sheetId, shiftedFills)
    else journal.bulkConstantFills.delete(sheetId)
  }
  // Journaled manual page breaks are a screen-space replacement set; a break
  // sitting on a deleted line disappears with it.
  const pageSetup = journal.pageSetup.get(sheetId)
  const breaksKey = axis === 'row' ? 'rowBreaks' : 'colBreaks'
  const breaks = pageSetup?.[breaksKey]
  if (pageSetup && breaks !== undefined) {
    gone?.breaks.push(...breaks.filter((position) => movePosition(position) === null))
    const moved = [
      ...new Set(
        breaks
          .map(movePosition)
          .concat(back?.breaks ?? [])
          .filter((position): position is number => position !== null && position > 0),
      ),
    ].sort((a, b) => a - b)
    journal.pageSetup.set(sheetId, { ...pageSetup, [breaksKey]: moved })
  }
  // the print area and title rows set in this session
  for (const key of ['printArea', 'printTitles'] as const) {
    const setup = journal.pageSetup.get(sheetId)
    const now = setup?.[key]
    const was = back?.print[key]
    // a value other than the one the delete left is the person's, and only moves
    const restored = was && was.left === now ? was.had : undefined
    if (!now && !restored) continue
    const moved = restored ?? moveFormula(now!, '', moveOf(op, '')!)
    const next = moved === '#REF!' ? null : moved
    if (gone) gone.print[key] = { had: now!, left: next }
    journal.pageSetup.set(sheetId, { ...setup, [key]: next })
  }
  // Session visuals and pending chart edits follow the same shift: the save
  // appends/applies them after the file's own structural pass, so they must
  // already live in post-operation coordinates.
  const shift = toRowColumnShift(rowColumnOp)
  journal.visualAdds.forEach((visual, at) => {
    journal.visualAdds[at] = shiftVisualForStructuralOp(visual, sheetId, sheetName, op)
  })
  shiftTableAdds(journal, sheetId, op)
  for (const [id, entry] of journal.visualEdits) {
    if (entry.sheetId !== sheetId || entry.anchor === undefined) continue
    const anchor = shiftOrRestore(shift, `edit:${id}`, entry.anchor, (at) =>
      shiftVisualAnchor(at, shift),
    )
    journal.visualEdits.set(id, { ...entry, anchor })
  }
  const move = sheetName === undefined ? null : moveOf(op, sheetName)
  if (move !== null) {
    for (const [chartPath, edit] of journal.chartEdits) {
      if (edit.series === undefined && edit.seriesSet === undefined) continue
      const map = shiftSeries(chartPath, move, shift)
      journal.chartEdits.set(chartPath, {
        ...edit,
        ...(edit.series && { series: edit.series.map((entry) => map(entry, entry.index)) }),
        ...(edit.seriesSet && {
          seriesSet: edit.seriesSet.map(shiftSeries(`${chartPath}:set`, move, shift)),
        }),
      })
    }
  }
  return cancels && back !== undefined && op.kind.startsWith('insert')
}
