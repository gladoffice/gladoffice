// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The edit journal's structural ops: inserted, deleted and moved rows and columns, and the visuals they shift (edit-journal.ts).
import { sayStructure } from './journal-places'
import type { WorkbookStructuralOp, WorkbookVisualObject } from '../shared/desktop-api'
import { columnLabel, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { splitSheetRef } from '@gladoffice/xlsx-gateway/domain/chart-visual'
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
  readonly links: [string, string | null][]
  readonly breaks: number[]
  /// anchors and chart references by visual: as they were, and as the delete left them
  readonly shifted: Map<string, { readonly had: unknown; readonly left: unknown }>
  /// the sheets marked as changed: rules, notes and filters
  readonly marks: readonly (readonly [Set<string>, ReadonlySet<string>])[]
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
  if (shift.removing) shift.lines?.shifted.set(key, { had: value, left })
  return left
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

/// Shifts a chart `c:f`-style reference on the edited sheet; null when the
/// whole referenced range was removed, the input when it cannot be parsed or
/// points at another sheet.
function shiftSeriesRef(ref: string, sheetName: string, shift: RowColumnShift): string | null {
  const split = splitSheetRef(ref)
  if (!split || split.sheetName !== sheetName) return ref
  let area
  try {
    area = parseRange(split.range)
  } catch {
    return ref
  }
  let start = shift.axis === 'row' ? area.startRow : area.startColumn
  let end = shift.axis === 'row' ? area.endRow : area.endColumn
  const { index, count } = shift
  if (shift.swap) {
    // Three-way like the save side: ranges inside one block move with it,
    // ranges outside or spanning stay; torn ranges keep their old text (the
    // save's own chart-reference pass decides whether that fails closed).
    const { first, second } = shift.swap
    const inside = (span: { start: number; end: number }): boolean =>
      start >= span.start && end <= span.end
    if (!inside(first) && !inside(second)) return ref
    const delta = swapPosition(start, shift.swap) - start
    start += delta
    end += delta
  } else if (shift.removing) {
    if (start >= index && end < index + count) return null
    start = start >= index + count ? start - count : start >= index ? index : start
    end = end >= index + count ? end - count : end >= index ? index - 1 : end
  } else if (end >= index) {
    // An insert above shifts the range, an insert inside extends it.
    if (start >= index) start += count
    end += count
  }
  const moved =
    shift.axis === 'row'
      ? { ...area, startRow: start, endRow: end }
      : { ...area, startColumn: start, endColumn: end }
  const name = sheetName.replace(/'/g, "''")
  const cell = (row: number, column: number): string => `$${columnLabel(column)}$${row + 1}`
  const head = cell(moved.startRow, moved.startColumn)
  const tail = cell(moved.endRow, moved.endColumn)
  return `'${name}'!${head}${head === tail ? '' : `:${tail}`}`
}

/// A destroyed reference drops so the save falls back to literal values.
function shiftSeriesEntry<
  T extends { valuesRef?: string | undefined; categoriesRef?: string | undefined },
>(entry: T, sheetName: string, shift: RowColumnShift, key: string): T {
  const next = { ...entry }
  for (const field of ['valuesRef', 'categoriesRef'] as const) {
    const moved = shiftOrRestore(shift, `${key}:${field}`, entry[field], (ref) =>
      ref === undefined ? ref : (shiftSeriesRef(ref, sheetName, shift) ?? undefined),
    )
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
  const anchor =
    visual.sheetId === sheetId
      ? shiftOrRestore(shift, visual.id, visual.anchor, (at) => shiftVisualAnchor(at, shift))
      : visual.anchor
  const chart =
    visual.chart === undefined || sheetName === undefined
      ? visual.chart
      : {
          ...visual.chart,
          series: visual.chart.series.map((series, at) =>
            shiftSeriesEntry(series, sheetName, shift, `${visual.id}:${at}`),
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
  sayStructure(journal, sheetId, op, true)
  ops.splice(index, 1)
  if (ops.length === 0) journal.structuralOps.delete(sheetId)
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

/// Undo of a delete returns what takes back the marks of changed rules, notes and filters
/// that the delete set: the rest of the undo step sets them again.
export function recordStructuralOp(
  journal: EditJournal,
  sheetId: string,
  op: StructuralJournalOp,
  sheetName?: string,
  undoing = false,
): (() => void) | undefined {
  sayStructure(journal, sheetId, op)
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
  if (!('index' in op)) return undefined
  const rowColumnOp = op
  const axis = op.kind === 'insert-cols' || op.kind === 'remove-cols' ? 'column' : 'row'
  const removing = op.kind === 'remove-rows' || op.kind === 'remove-cols'
  const swap = rowColumnOp.kind === 'move-rows' ? toSwapSpans(rowColumnOp) : null
  const back = cancels && !removing ? deletedLines.get(past) : undefined
  const gone: DeletedLines | undefined = removing
    ? {
        cells: [],
        fills: [],
        links: [],
        breaks: [],
        shifted: new Map(),
        marks: [journal.cfDirty, journal.dvDirty, journal.noteDirty, journal.filterDirty].map(
          (marked) => [marked, new Set(marked)],
        ),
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
  const links = journal.hyperlinks.get(sheetId)
  if (links) {
    const shiftedLinks = new Map<string, string | null>()
    for (const [key, target] of links) {
      const [row, column] = key.split(':').map(Number)
      if (row === undefined || column === undefined) continue
      const moved = movePosition(axis === 'row' ? row : column)
      if (moved === null) {
        gone?.links.push([key, target])
        continue
      }
      const next = axis === 'row' ? `${moved}:${column}` : `${row}:${moved}`
      shiftedLinks.set(next, target)
    }
    for (const [key, target] of back?.links ?? []) shiftedLinks.set(key, target)
    journal.hyperlinks.set(sheetId, shiftedLinks)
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
  if (sheetName !== undefined) {
    for (const [chartPath, edit] of journal.chartEdits) {
      if (edit.series === undefined && edit.seriesSet === undefined) continue
      journal.chartEdits.set(chartPath, {
        ...edit,
        ...(edit.series === undefined
          ? {}
          : {
              series: edit.series.map((entry) =>
                shiftSeriesEntry(entry, sheetName, shift, `${chartPath}:${entry.index}`),
              ),
            }),
        ...(edit.seriesSet === undefined
          ? {}
          : {
              seriesSet: edit.seriesSet.map((entry, at) =>
                shiftSeriesEntry(entry, sheetName, shift, `${chartPath}:set:${at}`),
              ),
            }),
      })
    }
  }
  return (
    back &&
    (() => {
      for (const [marked, before] of back.marks)
        for (const id of marked) if (!before.has(id)) marked.delete(id)
    })
  )
}

export function toSaveStructuralOps(journal: EditJournal): WorkbookStructuralOp[] {
  const ops: WorkbookStructuralOp[] = []
  for (const [sheetId, sheetOps] of journal.structuralOps) {
    if (isSheetRemoved(journal, sheetId)) continue
    for (const op of sheetOps) ops.push({ sheetId, ...op })
  }
  return ops
}
