// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The edit journal's structural ops: inserted, deleted and moved rows and columns, and the visuals they shift (edit-journal.ts).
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

interface RowColumnShift {
  readonly axis: 'row' | 'column'
  readonly removing: boolean
  readonly index: number
  readonly count: number
  /// Present for whole-row moves: the two adjacent blocks that swap places.
  readonly swap?: SwapSpans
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

function toRowColumnShift(op: {
  kind: string
  index: number
  count: number
  before?: number
}): RowColumnShift {
  return {
    axis: op.kind === 'insert-cols' || op.kind === 'remove-cols' ? 'column' : 'row',
    removing: op.kind === 'remove-rows' || op.kind === 'remove-cols',
    index: op.index,
    count: op.count,
    ...(op.kind === 'move-rows' && op.before !== undefined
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
>(entry: T, sheetName: string, shift: RowColumnShift): T {
  const next = { ...entry }
  if (entry.valuesRef !== undefined) {
    const moved = shiftSeriesRef(entry.valuesRef, sheetName, shift)
    if (moved === null) delete next.valuesRef
    else next.valuesRef = moved
  }
  if (entry.categoriesRef !== undefined) {
    const moved = shiftSeriesRef(entry.categoriesRef, sheetName, shift)
    if (moved === null) delete next.categoriesRef
    else next.categoriesRef = moved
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
    visual.sheetId === sheetId ? shiftVisualAnchor(visual.anchor, shift) : visual.anchor
  const chart =
    visual.chart === undefined || sheetName === undefined
      ? visual.chart
      : {
          ...visual.chart,
          series: visual.chart.series.map((series) => shiftSeriesEntry(series, sheetName, shift)),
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

export function recordStructuralOp(
  journal: EditJournal,
  sheetId: string,
  op: StructuralJournalOp,
  sheetName?: string,
): void {
  const ops = journal.structuralOps.get(sheetId) ?? []
  // Undo of a just-recorded insert arrives as its exact inverse remove: cancel the
  // pair instead of stacking two shifting ops. Otherwise a refused insert (e.g. the
  // structural-shift guard) could never be cleared from the journal and every later
  // save would keep hitting the same guard.
  const last = ops[ops.length - 1]
  const cancels =
    'index' in op &&
    last !== undefined &&
    'index' in last &&
    ((op.kind === 'remove-rows' || op.kind === 'remove-cols') &&
    last.kind === (op.kind === 'remove-rows' ? 'insert-rows' : 'insert-cols') &&
    last.index === op.index &&
    last.count === op.count
      ? true
      : // Undo of a move arrives as its exact inverse move.
        op.kind === 'move-rows' &&
        last.kind === 'move-rows' &&
        op.count === last.count &&
        op.index === (last.before > last.index ? last.before - last.count : last.before) &&
        op.before === (last.before > last.index ? last.index : last.index + last.count))
  if (cancels) {
    ops.pop()
    if (ops.length === 0) journal.structuralOps.delete(sheetId)
    else journal.structuralOps.set(sheetId, ops)
  } else {
    ops.push(op)
    journal.structuralOps.set(sheetId, ops)
  }

  // Merges don't move cells; covered-cell clears arrive as value mutations.
  // (`in` narrowing: TS doesn't compose `||` checks on multi-literal kinds.)
  if (!('index' in op)) return
  const rowColumnOp = op
  const axis = op.kind === 'insert-cols' || op.kind === 'remove-cols' ? 'column' : 'row'
  const removing = op.kind === 'remove-rows' || op.kind === 'remove-cols'
  const swap = rowColumnOp.kind === 'move-rows' ? toSwapSpans(rowColumnOp) : null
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
  if (sheetEntries && sheetEntries.size > 0) {
    const shifted = new Map<string, JournalEntry>()
    for (const entry of sheetEntries.values()) {
      const moved = movePosition(axis === 'row' ? entry.row : entry.column)
      if (moved === null) continue
      const next = axis === 'row' ? { ...entry, row: moved } : { ...entry, column: moved }
      shifted.set(`${next.row}:${next.column}`, next)
    }
    journal.cells.set(sheetId, shifted)
  }
  const fills = journal.bulkConstantFills.get(sheetId)
  if (fills && fills.length > 0) {
    const shiftedFills: JournalBulkConstantFill[] = []
    for (const fill of fills) {
      const start = axis === 'row' ? fill.startRow : fill.startColumn
      const end = axis === 'row' ? fill.endRow : fill.endColumn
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
  if (links && links.size > 0) {
    const shiftedLinks = new Map<string, string | null>()
    for (const [key, target] of links) {
      const [row, column] = key.split(':').map(Number)
      if (row === undefined || column === undefined) continue
      const moved = movePosition(axis === 'row' ? row : column)
      if (moved === null) continue
      const next = axis === 'row' ? `${moved}:${column}` : `${row}:${moved}`
      shiftedLinks.set(next, target)
    }
    journal.hyperlinks.set(sheetId, shiftedLinks)
  }
  // Journaled manual page breaks are a screen-space replacement set; a break
  // sitting on a deleted line disappears with it.
  const pageSetup = journal.pageSetup.get(sheetId)
  const breaksKey = axis === 'row' ? 'rowBreaks' : 'colBreaks'
  const breaks = pageSetup?.[breaksKey]
  if (pageSetup && breaks !== undefined) {
    const moved = [
      ...new Set(
        breaks
          .map(movePosition)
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
    journal.visualEdits.set(id, { ...entry, anchor: shiftVisualAnchor(entry.anchor, shift) })
  }
  if (sheetName !== undefined) {
    for (const [chartPath, edit] of journal.chartEdits) {
      if (edit.series === undefined && edit.seriesSet === undefined) continue
      journal.chartEdits.set(chartPath, {
        ...edit,
        ...(edit.series === undefined
          ? {}
          : { series: edit.series.map((entry) => shiftSeriesEntry(entry, sheetName, shift)) }),
        ...(edit.seriesSet === undefined
          ? {}
          : {
              seriesSet: edit.seriesSet.map((entry) => shiftSeriesEntry(entry, sheetName, shift)),
            }),
      })
    }
  }
}

export function toSaveStructuralOps(journal: EditJournal): WorkbookStructuralOp[] {
  const ops: WorkbookStructuralOp[] = []
  for (const [sheetId, sheetOps] of journal.structuralOps) {
    if (isSheetRemoved(journal, sheetId)) continue
    for (const op of sheetOps) ops.push({ sheetId, ...op })
  }
  return ops
}
