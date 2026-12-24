// SPDX-License-Identifier: Apache-2.0
/**
 * Which `propose_operations` batches the dock confirms first (docs/spec/ai.md,
 * Confirming destructive actions): deleting a sheet, many rows or columns, a large
 * range, or overwriting many cells that have content (freezing many formulas to values
 * among them). Read-only and bounded: at most
 * MAX_CHECKED_CELLS cells are read per written range.
 */
import type { DestructiveNotice } from '@gladoffice/platform'
import {
  copyTargetBounds,
  type CopyRangeOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import {
  parseAddress,
  parseRange,
  rangeAddresses,
  rangeCellCount,
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { MAX_READ_RANGE_CELLS, type SheetsSkillDeps } from './tools'

/** Deleting this many rows or columns in one batch is confirmed. */
const LARGE_LINE_COUNT = 10
/** Deleting or clearing a range of this many cells is confirmed. */
const LARGE_RANGE_CELLS = 100
/** Overwriting this many cells that have content is confirmed. */
const OVERWRITE_CELLS = 10
const MAX_CHECKED_CELLS = MAX_READ_RANGE_CELLS
/** Cells read for one batch at most. */
const MAX_BATCH_CHECKED_CELLS = 10 * MAX_READ_RANGE_CELLS

type Readers = Pick<SheetsSkillDeps, 'readCells' | 'ensureRangeLoaded'>
type Operation = Record<string, unknown>

/** The written cells' range of a write op, or null for any other op. */
function writtenRange(op: Operation): RangeBounds | null {
  switch (op.op) {
    case 'set_cell':
    case 'set_formula':
      return parseRange(String(op.address))
    case 'set_range': {
      if (typeof op.range === 'string') return parseRange(op.range)
      const start = parseAddress(String(op.start ?? 'A1'))
      const rows = Array.isArray(op.values) ? (op.values as unknown[][]) : []
      const width = Math.max(1, ...rows.map((row) => (Array.isArray(row) ? row.length : 1)))
      return {
        startRow: start.row,
        startColumn: start.column,
        endRow: start.row + Math.max(rows.length, 1) - 1,
        endColumn: start.column + width - 1,
      }
    }
    case 'fill_range':
      return parseRange(String(op.target))
    case 'copy_range':
    case 'move_range':
      return copyTargetBounds(op as unknown as CopyRangeOperation)
    default:
      return null
  }
}

/**
 * Cells with content in `bounds` (the first MAX_CHECKED_CELLS cells of a larger range);
 * with `formulas`, only the cells that hold a formula.
 */
async function filledCells(
  readers: Readers,
  sheetId: string,
  bounds: RangeBounds,
  formulas = false,
) {
  let checked = bounds
  if (rangeCellCount(bounds) > MAX_CHECKED_CELLS) {
    const width = bounds.endColumn - bounds.startColumn + 1
    const rows = Math.max(1, Math.floor(MAX_CHECKED_CELLS / width))
    checked = {
      ...bounds,
      endRow: Math.min(bounds.endRow, bounds.startRow + rows - 1),
      endColumn: Math.min(bounds.endColumn, bounds.startColumn + MAX_CHECKED_CELLS - 1),
    }
  }
  if ((await readers.ensureRangeLoaded?.(checked, sheetId)) === false) return 0
  const cells = readers.readCells(rangeAddresses(checked), sheetId)
  return Object.values(cells).filter(
    (cell) => !!cell.formula || (!formulas && cell.value !== null && cell.value !== ''),
  ).length
}

/** What the batch would destroy, the most severe first, or null. */
export async function destructiveOperations(
  input: Record<string, unknown>,
  readers: Readers,
): Promise<DestructiveNotice | null> {
  const operations = Array.isArray(input.operations) ? (input.operations as Operation[]) : []
  const sheets = new Set<string>()
  let rows = 0
  let columns = 0
  let cells = 0
  let overwritten = 0
  let checked = 0
  for (const op of operations) {
    if (!op || typeof op !== 'object') continue
    try {
      const sheetId = String(op.sheetId ?? '')
      if (op.op === 'delete_sheet') sheets.add(sheetId)
      else if (op.op === 'delete_rows') rows += Number(op.count) || 0
      else if (op.op === 'delete_cols') columns += Number(op.count) || 0
      else if (op.op === 'delete_cells' || op.op === 'clear_range')
        cells += rangeCellCount(parseRange(String(op.range)))
      else {
        // freezing formulas to values overwrites them (the formulas are gone)
        const freeze = op.op === 'convert_to_values'
        const written = freeze ? parseRange(String(op.range)) : writtenRange(op)
        if (written && checked < MAX_BATCH_CHECKED_CELLS) {
          checked += Math.min(rangeCellCount(written), MAX_CHECKED_CELLS)
          overwritten += await filledCells(readers, sheetId, written, freeze)
        }
      }
    } catch {
      // an op the parser rejects is refused by propose_operations itself
    }
  }
  if (sheets.size) return { kind: 'delete-sheets', count: sheets.size }
  if (rows >= LARGE_LINE_COUNT) return { kind: 'delete-rows', count: rows }
  if (columns >= LARGE_LINE_COUNT) return { kind: 'delete-columns', count: columns }
  if (cells >= LARGE_RANGE_CELLS) return { kind: 'delete-cells', count: cells }
  if (overwritten >= OVERWRITE_CELLS) return { kind: 'overwrite-cells', count: overwritten }
  return null
}
