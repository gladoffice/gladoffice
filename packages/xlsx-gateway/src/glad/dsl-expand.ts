// SPDX-License-Identifier: Apache-2.0
// The expansion of our operations; upstream's does every other one (domain/workbook-dsl.ts).
import { columnIndex, formatAddress, parseRange, rangeCellCount } from '../domain/cell-address'
import * as theirs from '../domain/workbook-dsl'
import { MAX_EXPANDED_CELL_OPS, MAX_RANGE_OP_CELLS } from '../domain/workbook-dsl'
import { CELL_STYLE_PRESETS } from './cell-styles'
import { cfScaleProblem } from './cf-threshold'
import { copyTargetBounds, validateCopyRange } from './copy-range'
import { isLayoutOp } from './dsl-kinds'
import { holds } from './move-references'
import type { EditChartOperation, PrimitiveOperation, WorkbookOperation } from './workbook-dsl'

type Theirs = readonly theirs.WorkbookOperation[]

/** Why operations cannot share a batch with a convert_to_values, or null */
export function convertToValuesBatchError(operations: readonly WorkbookOperation[]): string | null {
  return theirs.convertToValuesBatchError(operations as Theirs)
}

/// Layout operations that do not count as cell edits.
const FREE_OPS = new Set([
  'add_pivot',
  'edit_pivot',
  'delete_pivot',
  'edit_shape',
  'set_alt_text',
  'edit_chart',
  'add_conditional_format',
  'set_page_setup',
  'set_theme',
  'set_allow_edit_ranges',
])
const countsAsCell = (operation: PrimitiveOperation): boolean =>
  operation.op === 'set_cell' ||
  operation.op === 'set_formula' ||
  operation.op === 'clear_cell' ||
  (isLayoutOp(operation) && !FREE_OPS.has(operation.op))

/// Expands range operations into per-cell primitives so the preview, CAS checks, and both apply
/// paths keep working on single cells. sort_range and find_replace need `readCell` for it. The
/// operations go to upstream one by one, so its limit on a batch is counted here.
/// `wholeMoves`: for a grid that moves cells itself, a move_range stays one operation, and those after
/// it read the cells where it puts them.
export function expandToPrimitiveOps(
  operations: readonly WorkbookOperation[],
  readCell?: theirs.ExpandCellReader,
): PrimitiveOperation[]
export function expandToPrimitiveOps(
  operations: readonly WorkbookOperation[],
  readCell: theirs.ExpandCellReader,
  wholeMoves: true,
): (PrimitiveOperation | theirs.MoveRangeOperation)[]
export function expandToPrimitiveOps(
  operations: readonly WorkbookOperation[],
  readCell?: theirs.ExpandCellReader,
  wholeMoves = false,
): (PrimitiveOperation | theirs.MoveRangeOperation)[] {
  const convertBatchError = convertToValuesBatchError(operations)
  if (convertBatchError) throw new Error(convertBatchError)
  const expanded: (PrimitiveOperation | theirs.MoveRangeOperation)[] = []
  let read = readCell
  let cellOps = 0
  for (const operation of operations) {
    if (wholeMoves && read && operation.op === 'move_range') {
      validateCopyRange(operation, MAX_RANGE_OP_CELLS)
      expanded.push(operation)
      read = readerAfterMoves(read, [operation])
      continue
    }
    for (const primitive of expandOne(operation, read)) {
      if (countsAsCell(primitive)) cellOps += 1
      if (cellOps > MAX_EXPANDED_CELL_OPS)
        throw new Error(`The batch expands to more than ${MAX_EXPANDED_CELL_OPS} cell edits.`)
      expanded.push(primitive)
    }
  }
  return expanded
}

/** Reads cells where the moves will have put them, from a grid that has not made the moves yet. */
export function readerAfterMoves<Cell extends ReturnType<theirs.ExpandCellReader>>(
  readCell: (address: string, sheetId: string) => Cell,
  moves: readonly { readonly op: string }[],
): (address: string, sheetId: string) => Cell | { value: null } {
  let read: (address: string, sheetId: string) => Cell | { value: null } = readCell
  for (const move of moves) {
    if (!isMove(move)) continue
    const before = read
    const { sheetId: toSheet, sourceSheetId: fromSheet = toSheet } = move
    const from = parseRange(move.source)
    const to = copyTargetBounds(move)
    read = (address, sheetId) => {
      const cell = parseRange(address)
      if (sheetId === toSheet && holds(to, cell)) {
        const row = cell.startRow - to.startRow + from.startRow
        const column = cell.startColumn - to.startColumn + from.startColumn
        return before(formatAddress(row, column), fromSheet)
      }
      return sheetId === fromSheet && holds(from, cell) ? { value: null } : before(address, sheetId)
    }
  }
  return read
}
const isMove = (op: { readonly op: string }): op is theirs.MoveRangeOperation =>
  op.op === 'move_range'

function expandOne(
  operation: WorkbookOperation,
  readCell: theirs.ExpandCellReader | undefined,
): PrimitiveOperation[] {
  const upstreams = (own: WorkbookOperation = operation): PrimitiveOperation[] =>
    theirs.expandToPrimitiveOps([own] as Theirs, readCell)
  switch (operation.op) {
    case 'format_range': {
      const expanded = upstreams()
      // protection is journaled per cell, as Format Cells › Protection caps it
      const { locked, hidden } = operation.format
      if (
        (locked !== undefined || hidden !== undefined) &&
        rangeCellCount(parseRange(operation.range)) > 10_000
      )
        throw new Error('format_range locked / hidden covers more than 10,000 cells.')
      return expanded
    }
    case 'find_replace':
      return upstreams().map((next) => (next.op === 'set_cell' ? { ...next, typed: true } : next))
    case 'edit_pivot': {
      // the layout's guards are those of a new pivot
      const [pivot] = upstreams({ ...operation, op: 'add_pivot', sourceRange: '', targetCell: '' })
      return [{ ...operation, rowFields: (pivot as theirs.AddPivotOperation).rowFields }]
    }
    case 'add_conditional_format': {
      const expanded = upstreams()
      const problem = cfScaleProblem(operation.rule)
      if (problem) throw new Error(`add_conditional_format ${operation.rule.kind}: ${problem}.`)
      return expanded
    }
    case 'edit_chart':
      checkEditChart(operation)
      return [operation]
    // its schema has checked the rule, in `sheet apply` too
    case 'set_data_validation':
      return [operation]
    case 'remove_duplicates': {
      // Range-level like a large sort: the executor reads the block from the
      // grid, keeps the first of each row and rewrites only rows that move.
      const bounds = parseRange(operation.range)
      if (rangeCellCount(bounds) > MAX_RANGE_OP_CELLS) {
        throw new Error(
          `remove_duplicates covers more than ${MAX_RANGE_OP_CELLS.toLocaleString('en-US')} cells — use a smaller range.`,
        )
      }
      if (bounds.endRow - bounds.startRow + 1 < (operation.hasHeader ? 3 : 2)) {
        throw new Error('remove_duplicates needs at least two data rows.')
      }
      const outside = (operation.columns ?? []).filter((label) => {
        const column = columnIndex(label)
        return column < bounds.startColumn || column > bounds.endColumn
      })
      if (outside.length > 0) {
        throw new Error(
          `remove_duplicates columns ${outside.join(', ')} lie outside the range ${operation.range}.`,
        )
      }
      return [operation]
    }
    case 'text_to_columns': {
      const bounds = parseRange(operation.range)
      if (bounds.startColumn !== bounds.endColumn) {
        throw new Error('text_to_columns splits one column — give a range like "A2:A200".')
      }
      if ((operation.delimiter === 'custom') !== (operation.custom !== undefined)) {
        throw new Error(
          'text_to_columns takes custom (one character) exactly when delimiter is "custom".',
        )
      }
      if (rangeCellCount(bounds) > MAX_RANGE_OP_CELLS) {
        throw new Error(
          `text_to_columns covers more than ${MAX_RANGE_OP_CELLS.toLocaleString('en-US')} cells — split it in several ranges.`,
        )
      }
      return [operation]
    }
    case 'apply_cell_style':
      // Expands to the gallery's format patches, applied in order like the
      // ribbon does (per-edge borders need separate patches).
      if (rangeCellCount(parseRange(operation.range)) > MAX_RANGE_OP_CELLS) {
        throw new Error(
          `apply_cell_style covers more than ${MAX_RANGE_OP_CELLS.toLocaleString('en-US')} cells.`,
        )
      }
      return (CELL_STYLE_PRESETS[operation.style] ?? []).map((format) => ({
        op: 'format_range',
        sheetId: operation.sheetId,
        range: operation.range,
        format: { ...format },
      }))
    case 'goal_seek':
      if (operation.setCell === operation.byCell) {
        throw new Error('goal_seek setCell and byCell must be different cells.')
      }
      return [operation]
    case 'set_theme':
      if (!operation.theme && !operation.colors && !operation.fonts) {
        throw new Error('set_theme needs theme, colors or fonts.')
      }
      return [operation]
    case 'set_allow_edit_ranges': {
      const names = operation.ranges.map((entry) => entry.name)
      if (new Set(names).size !== names.length) {
        throw new Error('set_allow_edit_ranges names must be unique.')
      }
      return [operation]
    }
    case 'subtotal': {
      const bounds = parseRange(operation.range)
      const outside = [operation.groupBy, ...operation.columns].filter((label) => {
        const column = columnIndex(label)
        return column < bounds.startColumn || column > bounds.endColumn
      })
      if (outside.length > 0) {
        throw new Error(
          `subtotal columns ${outside.join(', ')} lie outside the range ${operation.range}.`,
        )
      }
      if (operation.columns.includes(operation.groupBy)) {
        throw new Error('subtotal groupBy cannot also be one of the subtotalled columns.')
      }
      if (bounds.endRow === bounds.startRow) {
        throw new Error('subtotal needs a header row and at least one data row.')
      }
      return [operation]
    }
    default:
      return upstreams()
  }
}

function checkEditChart(operation: EditChartOperation): void {
  if (
    operation.title === undefined &&
    operation.chartType === undefined &&
    !operation.colors &&
    (!operation.seriesColors || Object.keys(operation.seriesColors).length === 0) &&
    operation.legend === undefined &&
    operation.axisTitles === undefined &&
    operation.dataLabels === undefined &&
    operation.grouping === undefined &&
    operation.valueAxis === undefined &&
    (!operation.seriesAxis || Object.keys(operation.seriesAxis).length === 0) &&
    (!operation.trendlines || Object.keys(operation.trendlines).length === 0) &&
    (!operation.errorBars || Object.keys(operation.errorBars).length === 0) &&
    !operation.seriesData &&
    !operation.switchRowColumn
  ) {
    throw new Error(
      'edit_chart needs at least one of title / chartType / colors / legend / dataLabels / grouping / axisTitles / valueAxis / seriesAxis / trendlines / errorBars / seriesData / switchRowColumn.',
    )
  }
  if (operation.switchRowColumn && operation.seriesData)
    throw new Error('Use separate edit_chart operations for seriesData and switchRowColumn.')
  const bounds = operation.valueAxis
  if (
    bounds &&
    bounds.min === undefined &&
    bounds.max === undefined &&
    bounds.majorUnit === undefined
  ) {
    throw new Error(
      'edit_chart valueAxis needs min, max or majorUnit (null resets one to automatic).',
    )
  }
  if (
    typeof bounds?.min === 'number' &&
    typeof bounds.max === 'number' &&
    bounds.min >= bounds.max
  ) {
    throw new Error('edit_chart valueAxis needs min below max.')
  }
  for (const entry of operation.seriesData ?? []) {
    if (
      !entry.remove &&
      entry.name === undefined &&
      entry.valuesRange === undefined &&
      entry.categoriesRange === undefined
    ) {
      throw new Error(`seriesData[index=${entry.index}] needs a name or a data range.`)
    }
  }
}
