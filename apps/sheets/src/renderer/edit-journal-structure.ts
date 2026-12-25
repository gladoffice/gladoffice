// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The edit journal's structural ops: inserted, deleted and moved rows and columns, and the visuals they shift (edit-journal.ts).
import { targetAfter } from './moved-file-state'
import { keptSizes } from './visual-state'
import type { WorkbookStructuralOp, WorkbookVisualObject } from '../shared/desktop-api'
import { cellMover, moveFormula, type Move } from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import {
  type JournalEntry,
  type JournalBulkConstantFill,
  type StructuralJournalOp,
  type EditJournal,
  isSheetRemoved,
} from './edit-journal'

/// What deleting rows or columns takes out of the journal, clamps or cuts short, kept for
/// the Undo of that delete.
interface DeletedLines {
  readonly cells: JournalEntry[]
  readonly fills: JournalBulkConstantFill[]
  /// by the map they were in: the file's or the session's
  readonly links: Map<object, [string, string | null][]>
  readonly breaks: number[]
  readonly print: Partial<Record<'printArea' | 'printTitles', { had: string; left: string | null }>>
  /// anchors and chart references by visual: as they were, and as the delete left them
  readonly shifted: Map<string, { readonly had: unknown; readonly left: unknown }>
}
/// by the delete's op, and by the insert that undid it
const deletedLines = new WeakMap<StructuralJournalOp, DeletedLines>()

interface RowColumnShift {
  readonly axis: 'row' | 'column'
  readonly removing: boolean
  readonly index: number
  readonly count: number
  /// Present for whole-row moves: the two adjacent blocks that swap places.
  readonly swap?: SwapSpans
  /// Filled by a delete, read by the insert that undoes it.
  readonly lines?: DeletedLines | undefined
}

/// `move(value)`, or for the Undo of a delete the value from before it.
function shiftOrRestore<T>(shift: RowColumnShift, key: string, value: T, move: (value: T) => T): T {
  const kept = shift.lines?.shifted.get(key)
  if (!shift.removing && kept && JSON.stringify(kept.left) === JSON.stringify(value))
    return kept.had as T
  const left = move(value)
  const size = keptSizes.get(value as object)
  if (size) keptSizes.set(left as object, size)
  if (shift.removing) shift.lines?.shifted.set(key, { had: value, left })
  return left
}

/** `move(value)` for something of the session that `op` moves; the Undo of a delete gives back
 *  what it was. */
export function movedWith<T>(
  op: StructuralJournalOp,
  key: string,
  value: T,
  move: (value: T) => T,
): T {
  return 'index' in op ? shiftOrRestore(toRowColumnShift(op), key, value, move) : value
}

/** The links of every sheet, by sheet and `row:column`, after `op` of the sheet `sheetId`: each is
 *  where its cell went, or gone with it until an Undo, and opens the cells it opened. */
export function moveLinks<Target extends string | null>(
  sheets: ReadonlyMap<string, Map<string, Target>>,
  sheetId: string,
  sheetName: string,
  op: StructuralJournalOp,
): void {
  const move = moveOf(op, sheetName)
  if (!('index' in op) || !move) return
  const shift = toRowColumnShift(op)
  const kept = shift.lines?.links.get(sheets) ?? []
  const goes = cellMover(sheetName, move)
  for (const [id, links] of sheets) {
    const before = [...links]
    links.clear()
    for (const [key, target] of before) {
      const [row, column] = key.split(':').map(Number) as [number, number]
      const at = id === sheetId ? goes(row, column) : { row, column }
      if (!at) {
        kept.push([key, target])
        continue
      }
      const to = `${at.row}:${at.column}`
      const place = `link:${id}:${shift.removing ? to : key}`
      links.set(
        to,
        shiftOrRestore(shift, place, target, (old) =>
          targetAfter(old, id === sheetId ? sheetName : '', move),
        ),
      )
    }
    if (id === sheetId && !shift.removing)
      for (const [key, target] of kept) links.set(key, target as Target)
  }
  if (shift.removing) shift.lines?.links.set(sheets, kept)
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

function toRowColumnShift(op: Extract<StructuralJournalOp, { index: number }>): RowColumnShift {
  return {
    lines: deletedLines.get(op),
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

/// A destroyed reference drops so the save falls back to literal values.
function shiftSeriesEntry<
  T extends { valuesRef?: string | undefined; categoriesRef?: string | undefined },
>(entry: T, move: Move, shift: RowColumnShift, key: string): T {
  const next = { ...entry }
  for (const field of ['valuesRef', 'categoriesRef'] as const) {
    const moved = shiftOrRestore(shift, `${key}:${field}`, entry[field], (ref) => {
      const goes = ref && moveFormula(ref, '', move)
      return goes?.includes('#REF!') ? undefined : goes
    })
    if (moved === undefined) delete next[field]
    else next[field] = moved
  }
  return next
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
          series: visual.chart.series.map((series, at) =>
            shiftSeriesEntry(series, move, shift, `${visual.id}:${at}`),
          ),
        }
  return { ...visual, anchor, ...(chart === undefined ? {} : { chart }) }
}

/// Records a row/column insert/removal and shifts existing cell entries into
/// the new coordinate space (entries inside a removed range are dropped).
/// `sheetName` (the edited sheet's name) additionally shifts chart series
/// references held in the journal.
/// Removes a previously recorded op by identity (undo of a ribbon-recorded
/// op, e.g. set-col-style). No-op if absent.
export function removeStructuralOp(
  journal: EditJournal,
  sheetId: string,
  op: StructuralJournalOp,
): void {
  const ops = journal.structuralOps.get(sheetId)
  if (!ops) return
  const index = ops.lastIndexOf(op)
  if (index === -1) return
  ops.splice(index, 1)
  if (ops.length === 0) journal.structuralOps.delete(sheetId)
}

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

/// The index of the newest row or column op if `op` is its exact inverse, else -1.
function inverseAt(ops: readonly StructuralJournalOp[], op: StructuralJournalOp): number {
  let at = ops.length - 1
  while (at >= 0 && !('index' in ops[at]!)) at -= 1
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
  const inverse = `${does === 'insert' ? 'remove' : 'insert'}-${axis}`
  return past.kind === inverse && past.index === op.index ? at : -1
}

/// True for the Undo of a delete: the journal has the edits of the deleted lines back, and
/// the cells the rest of the undo step writes are the file's.
export function recordStructuralOp(
  journal: EditJournal,
  sheetId: string,
  op: StructuralJournalOp,
  sheetName?: string,
  undoing = false,
): boolean {
  const ops = journal.structuralOps.get(sheetId) ?? []
  // Undo runs the exact inverse of the newest row or column op, and whatever was recorded
  // after that op has been undone too: the list goes back to where it stood before it.
  // By hand only a delete right after its insert does the same, so that an insert the save
  // refuses can be cleared; not where the same lines had been deleted before, as Undo would
  // then take the blank ones for those.
  const at = inverseAt(ops, op)
  const past = ops[at]
  const cancels =
    past !== undefined &&
    (undoing ||
      (at === ops.length - 1 &&
        !op.kind.startsWith('insert') &&
        inverseAt(ops.slice(0, at), past) === -1))
  if (cancels) {
    ops.length = at
    if (ops.length === 0) journal.structuralOps.delete(sheetId)
  } else {
    ops.push(op)
    journal.structuralOps.set(sheetId, ops)
  }

  // Merges don't move cells; covered-cell clears arrive as value mutations.
  // (`in` narrowing: TS doesn't compose `||` checks on multi-literal kinds.)
  if (!('index' in op)) return false
  const rowColumnOp = op
  const axis = op.kind === 'insert-cols' || op.kind === 'remove-cols' ? 'column' : 'row'
  const removing = op.kind === 'remove-rows' || op.kind === 'remove-cols'
  const swap = rowColumnOp.kind === 'move-rows' ? toSwapSpans(rowColumnOp) : null
  const back = cancels && !removing ? deletedLines.get(past) : undefined
  const gone: DeletedLines | undefined = removing
    ? {
        cells: [],
        fills: [],
        links: new Map(),
        breaks: [],
        print: {},
        shifted: new Map(),
      }
    : undefined
  const lines = gone ?? back
  if (lines) deletedLines.set(op, lines)
  const movePosition = (position: number): number | null => {
    const { index, count } = rowColumnOp
    if (swap) return swapPosition(position, swap)
    if (removing) {
      if (position >= index && position < index + count) return null
      return position >= index + count ? position - count : position
    }
    return position >= index ? position + count : position
  }
  const sheetEntries = journal.cells.get(sheetId)
  if (sheetEntries) {
    const shifted = new Map<string, JournalEntry>()
    for (const entry of sheetEntries.values()) {
      const moved = movePosition(axis === 'row' ? entry.row : entry.column)
      if (moved === null) {
        gone?.cells.push(entry)
        continue
      }
      const next = axis === 'row' ? { ...entry, row: moved } : { ...entry, column: moved }
      shifted.set(`${next.row}:${next.column}`, next)
    }
    for (const entry of back?.cells ?? []) shifted.set(`${entry.row}:${entry.column}`, entry)
    journal.cells.set(sheetId, shifted)
  }
  const fills = journal.bulkConstantFills.get(sheetId) ?? []
  if (fills.length > 0 || back) {
    const shiftedFills = [...(back?.fills ?? [])]
    for (const fill of fills) {
      const start = axis === 'row' ? fill.startRow : fill.startColumn
      const end = axis === 'row' ? fill.endRow : fill.endColumn
      const from = Math.max(start, rowColumnOp.index)
      const to = Math.min(end, rowColumnOp.index + rowColumnOp.count - 1)
      if (from <= to)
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
  moveLinks(journal.hyperlinks, sheetId, sheetName ?? '', op)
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
      journal.chartEdits.set(chartPath, {
        ...edit,
        ...(edit.series === undefined
          ? {}
          : {
              series: edit.series.map((entry) =>
                shiftSeriesEntry(entry, move, shift, `${chartPath}:${entry.index}`),
              ),
            }),
        ...(edit.seriesSet === undefined
          ? {}
          : {
              seriesSet: edit.seriesSet.map((entry, at) =>
                shiftSeriesEntry(entry, move, shift, `${chartPath}:set:${at}`),
              ),
            }),
      })
    }
  }
  return back !== undefined
}

export function toSaveStructuralOps(journal: EditJournal): WorkbookStructuralOp[] {
  const ops: WorkbookStructuralOp[] = []
  for (const [sheetId, sheetOps] of journal.structuralOps) {
    if (isSheetRemoved(journal, sheetId)) continue
    for (const op of sheetOps) ops.push({ sheetId, ...op })
  }
  return ops
}
