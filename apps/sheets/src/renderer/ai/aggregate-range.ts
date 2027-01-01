// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * aggregate_range tool implementation: batched statistics that never load the
 * grid or touch the formula engine — the supported path for distinct counts
 * and frequency questions on large streamed workbooks. Extracted from App.tsx.
 */
import {
  columnLabel,
  formatAddress,
  parseAddress,
  rangeCellCount,
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { CellScalar } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { changesStructure, isSheetRemoved, journalEntriesInRange } from '../edit-journal'
import { hasMovedCells } from '../file-cells'
import { computedValue } from '../hidden-zeros'
import { createRangeAggregator, type RangeAggregate } from './aggregate'
import type { WorkbookReadContext } from './workbook-readers'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'

interface ConstantFill {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
  readonly value: CellScalar
}

interface ClippedFill extends ConstantFill {
  readonly priority: number
}

interface FillSegment {
  readonly startColumn: number
  readonly endColumn: number
  readonly value: CellScalar
  readonly priority: number
}

interface FillBand {
  readonly startRow: number
  endRow: number
  readonly segments: FillSegment[]
}

interface SweepEvents {
  readonly add: number[]
  readonly remove: number[]
}

function sweepEvent(events: Map<number, SweepEvents>, position: number): SweepEvents {
  let event = events.get(position)
  if (!event) {
    event = { add: [], remove: [] }
    events.set(position, event)
  }
  return event
}

function heapPush(heap: number[], value: number, fills: readonly ClippedFill[]): void {
  heap.push(value)
  let index = heap.length - 1
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2)
    if (fills[heap[parent]!]!.priority >= fills[value]!.priority) break
    heap[index] = heap[parent]!
    index = parent
  }
  heap[index] = value
}

function heapPop(heap: number[], fills: readonly ClippedFill[]): void {
  const tail = heap.pop()
  if (tail === undefined || heap.length === 0) return
  let index = 0
  while (true) {
    const left = index * 2 + 1
    if (left >= heap.length) break
    const right = left + 1
    const child =
      right < heap.length && fills[heap[right]!]!.priority > fills[heap[left]!]!.priority
        ? right
        : left
    if (fills[heap[child]!]!.priority <= fills[tail]!.priority) break
    heap[index] = heap[child]!
    index = child
  }
  heap[index] = tail
}

function winningColumnSegments(
  fills: readonly ClippedFill[],
  rowActive: ReadonlySet<number>,
): FillSegment[] {
  const events = new Map<number, SweepEvents>()
  for (const fillIndex of rowActive) {
    const fill = fills[fillIndex]!
    sweepEvent(events, fill.startColumn).add.push(fillIndex)
    sweepEvent(events, fill.endColumn + 1).remove.push(fillIndex)
  }
  const points = [...events.keys()].sort((left, right) => left - right)
  const columnActive = new Set<number>()
  const heap: number[] = []
  const segments: FillSegment[] = []
  for (let at = 0; at + 1 < points.length; at += 1) {
    const point = points[at]!
    const event = events.get(point)!
    for (const fillIndex of event.remove) columnActive.delete(fillIndex)
    for (const fillIndex of event.add) {
      columnActive.add(fillIndex)
      heapPush(heap, fillIndex, fills)
    }
    while (heap[0] !== undefined && !columnActive.has(heap[0])) heapPop(heap, fills)
    const winnerIndex = heap[0]
    const nextPoint = points[at + 1]!
    if (winnerIndex === undefined || nextPoint <= point) continue
    const winner = fills[winnerIndex]!
    const previous = segments[segments.length - 1]
    if (previous?.priority === winner.priority && previous.endColumn + 1 === point) {
      segments[segments.length - 1] = { ...previous, endColumn: nextPoint - 1 }
    } else {
      segments.push({
        startColumn: point,
        endColumn: nextPoint - 1,
        value: winner.value,
        priority: winner.priority,
      })
    }
  }
  return segments
}

function sameFillSegments(left: readonly FillSegment[], right: readonly FillSegment[]): boolean {
  return (
    left.length === right.length &&
    left.every(
      (segment, index) =>
        segment.startColumn === right[index]?.startColumn &&
        segment.endColumn === right[index]?.endColumn &&
        segment.priority === right[index]?.priority,
    )
  )
}

function buildFillBands(fills: readonly ConstantFill[], bounds: RangeBounds): FillBand[] {
  const clipped: ClippedFill[] = []
  fills.forEach((fill, priority) => {
    const startRow = Math.max(fill.startRow, bounds.startRow)
    const endRow = Math.min(fill.endRow, bounds.endRow)
    const startColumn = Math.max(fill.startColumn, bounds.startColumn)
    const endColumn = Math.min(fill.endColumn, bounds.endColumn)
    if (startRow > endRow || startColumn > endColumn) return
    clipped.push({
      startRow,
      endRow,
      startColumn,
      endColumn,
      value: fill.value,
      priority,
    })
  })
  if (clipped.length === 0) return []

  const events = new Map<number, SweepEvents>()
  clipped.forEach((fill, fillIndex) => {
    sweepEvent(events, fill.startRow).add.push(fillIndex)
    sweepEvent(events, fill.endRow + 1).remove.push(fillIndex)
  })
  const points = [...events.keys()].sort((left, right) => left - right)
  const rowActive = new Set<number>()
  const bands: FillBand[] = []
  for (let at = 0; at + 1 < points.length; at += 1) {
    const point = points[at]!
    const event = events.get(point)!
    for (const fillIndex of event.remove) rowActive.delete(fillIndex)
    for (const fillIndex of event.add) rowActive.add(fillIndex)
    if (rowActive.size === 0) continue
    const segments = winningColumnSegments(clipped, rowActive)
    if (segments.length === 0) continue
    const endRow = points[at + 1]! - 1
    const previous = bands[bands.length - 1]
    if (
      previous &&
      previous.endRow + 1 === point &&
      sameFillSegments(previous.segments, segments)
    ) {
      previous.endRow = endRow
    } else {
      bands.push({ startRow: point, endRow, segments })
    }
  }
  return bands
}

function fillSegmentAt(
  bands: readonly FillBand[],
  row: number,
  column: number,
): FillSegment | undefined {
  let low = 0
  let high = bands.length - 1
  let band: FillBand | undefined
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const candidate = bands[middle]!
    if (row < candidate.startRow) high = middle - 1
    else if (row > candidate.endRow) low = middle + 1
    else {
      band = candidate
      break
    }
  }
  if (!band) return undefined
  low = 0
  high = band.segments.length - 1
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const segment = band.segments[middle]!
    if (column < segment.startColumn) high = middle - 1
    else if (column > segment.endColumn) low = middle + 1
    else return segment
  }
  return undefined
}

function filledAreaInRange(bands: readonly FillBand[], bounds: RangeBounds): number {
  let area = 0
  for (const band of bands) {
    const startRow = Math.max(bounds.startRow, band.startRow)
    const endRow = Math.min(bounds.endRow, band.endRow)
    if (startRow > endRow) continue
    const rowCount = endRow - startRow + 1
    for (const segment of band.segments) {
      const startColumn = Math.max(bounds.startColumn, segment.startColumn)
      const endColumn = Math.min(bounds.endColumn, segment.endColumn)
      if (startColumn <= endColumn) area += rowCount * (endColumn - startColumn + 1)
    }
  }
  return area
}

interface AggregateRangeOptions {
  /**
   * Leave out rows the file marks hidden (manual hide or a saved AutoFilter),
   * read from the per-batch row properties so never-loaded windows count too.
   */
  skipFileHiddenRows?: boolean
  /**
   * Count only the rows whose cell in `column` (zero-based) equals `equals`, text
   * compared case-insensitively as SUMIF does; the range must be one column.
   */
  where?: { column: number; equals: CellScalar }
  /** Give up with an error after this long (default 20 s); the reads yield between batches. */
  timeLimitMs?: number
}

const DEFAULT_TIME_LIMIT_MS = 20_000
const sameCriterion = (value: CellScalar, wanted: CellScalar): boolean =>
  typeof value === 'string' && typeof wanted === 'string'
    ? value.trim().toLowerCase() === wanted.trim().toLowerCase()
    : value === wanted || (value === null && wanted === '') || (value === '' && wanted === null)

/**
 * Where the cells go: straight into the aggregator, or, with a criteria column, into
 * per-row maps that are matched and aggregated at the end.
 */
function createSink(bounds: RangeBounds, where: AggregateRangeOptions['where']) {
  const aggregator = createRangeAggregator()
  const values = new Map<number, CellScalar>()
  const keys = new Map<number, CellScalar>()
  let counted = 0
  return {
    /** The block to read: the range, widened to the criteria column. */
    readBounds: where
      ? {
          ...bounds,
          startColumn: Math.min(bounds.startColumn, where.column),
          endColumn: Math.max(bounds.endColumn, where.column),
        }
      : bounds,
    cell(row: number, column: number, value: CellScalar) {
      if (row < bounds.startRow || row > bounds.endRow) return
      if (!where) {
        if (column < bounds.startColumn || column > bounds.endColumn) return
        aggregator.add(value)
        counted += 1
        return
      }
      if (column === bounds.startColumn) values.set(row, value)
      if (column === where.column) keys.set(row, value)
    },
    /** A constant over a fill segment's cells, less the cells edits override. */
    fill(
      rows: { startRow: number; endRow: number },
      segment: FillSegment,
      repetitions: number,
      skip: (row: number, column: number) => boolean,
    ) {
      if (!where) {
        aggregator.addRepeated(segment.value, repetitions)
        counted += repetitions
        return
      }
      for (const column of new Set([bounds.startColumn, where.column])) {
        if (column < segment.startColumn || column > segment.endColumn) continue
        for (let row = rows.startRow; row <= rows.endRow; row += 1)
          if (!skip(row, column)) this.cell(row, column, segment.value)
      }
    },
    finish(clamped: RangeBounds, hiddenRows: ReadonlySet<number>): RangeAggregate {
      if (!where) {
        const hiddenCells = hiddenRows.size * (clamped.endColumn - clamped.startColumn + 1)
        aggregator.addEmpty(rangeCellCount(clamped) - hiddenCells - counted)
        return aggregator.finish(50)
      }
      for (let row = bounds.startRow; row <= Math.min(bounds.endRow, clamped.endRow); row += 1)
        if (!hiddenRows.has(row) && sameCriterion(keys.get(row) ?? null, where.equals))
          aggregator.add(values.get(row) ?? null)
      return aggregator.finish(50)
    },
  }
}

export async function aggregateWorkbookRange(
  ctx: WorkbookReadContext,
  sheetIdArg: string | undefined,
  bounds: RangeBounds,
  options: AggregateRangeOptions = {},
): Promise<{ ok: true; aggregate: RangeAggregate } | { ok: false; error: string }> {
  if (options.where && bounds.startColumn !== bounds.endColumn)
    return { ok: false, error: 'With where, aggregate one column at a time.' }
  const sink = createSink(bounds, options.where)
  const readBounds = sink.readBounds
  const state = ctx.lazyWorkbookRef.current
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const activeSheetId = workbook?.getActiveSheet()?.getSheetId()
  if (!state) {
    // Demo workbook: the snapshot holds every cell in memory.
    const snapshot = ctx.adapterRef.current.getSnapshot()
    const sheet = sheetIdArg
      ? snapshot.sheets.find((candidate) => candidate.id === sheetIdArg)
      : (snapshot.sheets.find((candidate) => candidate.id === activeSheetId) ?? snapshot.sheets[0])
    if (!sheet) {
      return {
        ok: false,
        error: sheetIdArg
          ? `Unknown sheet: ${sheetIdArg} (use an id from get_workbook_context)`
          : 'No workbook is open.',
      }
    }
    const worksheet = workbook?.getSheetBySheetId(sheet.id)
    for (const [address, cell] of Object.entries(sheet.cells)) {
      const position = parseAddress(address)
      if (
        position.row < readBounds.startRow ||
        position.row > readBounds.endRow ||
        position.column < readBounds.startColumn ||
        position.column > readBounds.endColumn
      ) {
        continue
      }
      let value = cell.value
      // The in-memory model stores value:null for formula cells; the computed
      // value lives in Univer's formula engine — backfill like find_cells.
      if (cell.formula && value === null && worksheet) {
        try {
          value = (worksheet.getRange(address).getValue() as CellScalar) ?? null
        } catch {
          /* fail-open: count the cell as empty */
        }
      }
      sink.cell(position.row, position.column, value)
    }
    return { ok: true, aggregate: sink.finish(bounds, new Set()) }
  }
  const sheetId = sheetIdArg ?? activeSheetId
  if (!sheetId) return { ok: false, error: 'No workbook is open.' }
  if (isSheetRemoved(state.editJournal, sheetId)) {
    return { ok: false, error: `Unknown sheet: ${sheetId}` }
  }
  const sheetMeta = state.file.sheets.find((candidate) => candidate.id === sheetId)
  if (!sheetMeta) {
    return {
      ok: false,
      error:
        'aggregate_range only works on sheets that came with the file — read sheets added this session with read_range.',
    }
  }
  const { editJournal } = state
  if (
    changesStructure(editJournal.structuralOps.get(sheetId)) ||
    hasMovedCells(editJournal, sheetId)
  ) {
    return {
      ok: false,
      error:
        'aggregate_range is unavailable after rows, columns or cells moved on this sheet in this session — save the file first, then retry.',
    }
  }
  // Cells and declarative fills written this session can sit below/right of
  // the file extent.
  let extentRows = sheetMeta.rowCount
  let extentColumns = sheetMeta.columnCount
  for (const entry of state.editJournal.cells.get(sheetId)?.values() ?? []) {
    if (!entry.hasValue) continue
    extentRows = Math.max(extentRows, entry.row + 1)
    extentColumns = Math.max(extentColumns, entry.column + 1)
  }
  const bulkFills = state.editJournal.bulkConstantFills.get(sheetId) ?? []
  for (const fill of bulkFills) {
    extentRows = Math.max(extentRows, fill.endRow + 1)
    extentColumns = Math.max(extentColumns, fill.endColumn + 1)
  }
  const clamped = {
    startRow: readBounds.startRow,
    endRow: Math.min(readBounds.endRow, extentRows - 1),
    startColumn: readBounds.startColumn,
    endColumn: Math.min(readBounds.endColumn, extentColumns - 1),
  }
  if (clamped.startRow > clamped.endRow || clamped.startColumn > clamped.endColumn) {
    return {
      ok: false,
      error: `The range is outside the sheet data extent A1:${columnLabel(extentColumns - 1)}${extentRows}.`,
    }
  }
  const worksheet = workbook?.getSheetBySheetId(sheetId)
  const fillBands = buildFillBands(bulkFills, clamped)
  // Explicit content entries win over every fill; style-only entries do not.
  const journalValues = new Map<string, { row: number; column: number; value: CellScalar }>()
  for (const entry of journalEntriesInRange(state.editJournal, sheetId, clamped)) {
    if (!entry.hasValue) continue
    let value = entry.value ?? null
    // Journal formula entries store value:null; the computed result lives in
    // Univer (journal edits are always applied there) — backfill like find_cells.
    if (entry.formula && value === null && worksheet) {
      try {
        value = computedValue(worksheet.getRange(formatAddress(entry.row, entry.column)))
      } catch {
        /* fail-open: count the cell as empty */
      }
    }
    journalValues.set(`${entry.row}:${entry.column}`, {
      row: entry.row,
      column: entry.column,
      value,
    })
  }

  const timeLimit = options.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS
  const started = Date.now()
  const fileEndRow = Math.min(clamped.endRow, sheetMeta.rowCount - 1)
  const fileEndColumn = Math.min(clamped.endColumn, sheetMeta.columnCount - 1)
  const hiddenRows = new Set<number>()
  if (clamped.startRow <= fileEndRow && clamped.startColumn <= fileEndColumn) {
    const width = fileEndColumn - clamped.startColumn + 1
    const batchRows = Math.max(1, Math.floor(18_000 / width))
    for (let startRow = clamped.startRow; startRow <= fileEndRow; startRow += batchRows) {
      // Let the page paint and respond between batches; give up past the limit.
      if (startRow > clamped.startRow) {
        await yieldToMain()
        if (Date.now() - started >= timeLimit)
          return {
            ok: false,
            error: `aggregate_range stopped after ${Math.round(timeLimit / 1000)} s without an answer: the range is too large to read in time. Aggregate a smaller block of rows at a time.`,
          }
      }
      const endRow = Math.min(startRow + batchRows - 1, fileEndRow)
      const batchBounds = {
        startRow,
        endRow,
        startColumn: clamped.startColumn,
        endColumn: fileEndColumn,
      }
      // Fully overlaid chunks do not depend on the sidecar or its indexing
      // progress. This is the common whole-column-fill path. Skipping hidden
      // rows still needs the batch's row properties, so that mode reads anyway.
      if (
        !options.skipFileHiddenRows &&
        filledAreaInRange(fillBands, batchBounds) === rangeCellCount(batchBounds)
      )
        continue
      let result
      try {
        result = await window.desktopApi.readWorkbookRange({
          sessionId: state.file.sessionId,
          sheetId,
          range: batchBounds,
        })
      } catch (error: unknown) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Failed to read the range.',
        }
      }
      if (result.indexedThroughRow === null || result.indexedThroughRow < endRow) {
        return {
          ok: false,
          error: 'The range is still being indexed — retry after workbook indexing completes.',
        }
      }
      if (options.skipFileHiddenRows) {
        for (const row of result.rows ?? []) {
          if (row.hidden && row.row >= startRow && row.row <= endRow) hiddenRows.add(row.row)
        }
      }
      for (const cell of result.cells) {
        if (
          cell.row < startRow ||
          cell.row > endRow ||
          cell.column < clamped.startColumn ||
          cell.column > fileEndColumn ||
          hiddenRows.has(cell.row) ||
          journalValues.has(`${cell.row}:${cell.column}`) ||
          fillSegmentAt(fillBands, cell.row, cell.column)
        ) {
          continue
        }
        sink.cell(cell.row, cell.column, cell.value)
      }
    }
  }
  // Fills and journal values land after the reads so file-hidden rows are known.
  const fillOverrideCounts = new Map<FillSegment, number>()
  for (const entry of journalValues.values()) {
    if (hiddenRows.has(entry.row)) continue
    const segment = fillSegmentAt(fillBands, entry.row, entry.column)
    if (segment) fillOverrideCounts.set(segment, (fillOverrideCounts.get(segment) ?? 0) + 1)
  }
  const overridden = (row: number, column: number) =>
    hiddenRows.has(row) || journalValues.has(`${row}:${column}`)
  for (const band of fillBands) {
    let rowCount = band.endRow - band.startRow + 1
    for (const row of hiddenRows) if (row >= band.startRow && row <= band.endRow) rowCount -= 1
    for (const segment of band.segments) {
      const repetitions =
        rowCount * (segment.endColumn - segment.startColumn + 1) -
        (fillOverrideCounts.get(segment) ?? 0)
      sink.fill(band, segment, repetitions, overridden)
    }
  }
  for (const { row, column, value } of journalValues.values()) {
    if (hiddenRows.has(row)) continue
    sink.cell(row, column, value)
  }
  return { ok: true, aggregate: sink.finish(clamped, hiddenRows) }
}
