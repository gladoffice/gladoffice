// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The streamed-workbook gates, table overlap and pivot-edit targets the planner and the executor check (plan-operations.ts). */
import {
  columnIndex,
  parseRange,
  type RangeBounds,
  parseAddress,
  rangeCellCount,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import {
  copyTargetBounds,
  MAX_EXPANDED_CELL_OPS,
  type MoveRangeOperation,
  type PrimitiveOperation,
  type WorkbookOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { areaText, moveFormula } from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { type StringKey, t } from '../i18n/locale'
import { type PivotEditContext, findPivotAt, pivotEditTarget } from '../pivot-actions'
import {
  type GateFailure,
  largeSheetFailure,
  pivotSheetFailure,
  pivotSourceFailure,
  sheetPartFailure,
  tableLinesFailure,
  tableOverlapping,
  wholeGridFailure,
} from '../sheet-gates'
import { pivotAreas } from '../sheet-pivots'
import { isWholeInGrid, type LazyWorkbookState, type UniverRuntime } from '../univer-state'
import { holdsCellPictures } from '../visuals-loader'

type WriteArea = { sheetId: string; bounds: RangeBounds; op: string; bulk: boolean }

/** The cells whose content an op writes, and whether the grid does it in one step at the op's own
 *  turn (`bulk`) rather than cell by cell after every such step. */
function contentWritten(op: WorkbookOperation): Omit<WriteArea, 'op' | 'sheetId'> | null {
  switch (op.op) {
    case 'set_cell':
    case 'set_formula':
    case 'clear_cell':
      return { bounds: parseRange(op.address), bulk: false }
    case 'set_range': {
      const start = op.range ?? op.start
      if (!start) return null
      const { startRow, startColumn } = parseRange(start)
      const endRow = startRow + op.values.length - 1
      const endColumn = startColumn + (op.values[0]?.length ?? 1) - 1
      return { bounds: { startRow, endRow, startColumn, endColumn }, bulk: false }
    }
    case 'clear_range':
    case 'find_replace':
    case 'sort_range': {
      const bounds = parseRange(op.range)
      return { bounds, bulk: rangeCellCount(bounds) > MAX_EXPANDED_CELL_OPS }
    }
    case 'fill_range':
      return { bounds: parseRange(op.target), bulk: true }
    case 'copy_range':
      return { bounds: copyTargetBounds(op), bulk: true }
    case 'remove_duplicates':
      return { bounds: parseRange(op.range), bulk: true }
    case 'text_to_columns':
      // how far right it writes depends on the texts
      return { bounds: { ...parseRange(op.range), endColumn: Infinity }, bulk: true }
    case 'add_image':
      return op.placement === 'inCell' ? { bounds: parseRange(op.anchorCell), bulk: true } : null
    case 'goal_seek':
      return { bounds: parseRange(op.byCell), bulk: true }
    default:
      return null
  }
}

const REWRITES = new Set([
  ...['find_replace', 'sort_range', 'remove_duplicates', 'text_to_columns'],
  // takes the place of a content that would be written after it
  'add_image',
])

/** An op that rewrites cells from what they hold, over cells an earlier op of the batch writes. One
 *  of the two then works cell by cell: it is planned from the grid before the batch and written after
 *  the other, so one change undoes the other. Two bulk steps run in order. */
export function rewriteAfterWriteError(operations: readonly WorkbookOperation[]): string | null {
  const written: WriteArea[] = []
  for (const op of operations) {
    if (op.op === 'move_range') {
      const from = { sheetId: op.sourceSheetId ?? op.sheetId, bounds: parseRange(op.source) }
      const moved = written.filter(
        ({ sheetId, bounds }) => sheetId === from.sheetId && areasOverlap(bounds, from.bounds),
      )
      for (const entry of moved)
        written.push({ ...entry, sheetId: op.sheetId, bounds: copyTargetBounds(op) })
      continue
    }
    const writes = contentWritten(op)
    if (!writes || !('sheetId' in op)) continue
    const { sheetId } = op
    if (!sheetId) continue
    if (REWRITES.has(op.op)) {
      const place = 'range' in op ? String(op.range) : areaText(writes.bounds)
      const range = parseRange(place)
      const earlier = written.find(
        (entry) =>
          entry.sheetId === sheetId &&
          !(entry.bulk && writes.bulk) &&
          areasOverlap(entry.bounds, range),
      )
      if (earlier)
        return (
          `${op.op} on ${place} overlaps cells an earlier ${earlier.op} in this batch writes; ` +
          'it would work on their old content and one of the two changes would be lost. ' +
          (op.op === 'find_replace' && earlier.op === 'find_replace'
            ? 'Put both changes in one find_replace or propose it in a separate batch after this one.'
            : 'Propose it in a separate batch after this one.')
        )
    }
    written.push({ sheetId, op: op.op, ...writes })
  }
  return null
}

/** Single cells and formats are written after the moves of their batch, so an earlier one would miss
 *  the cells that a move takes away or the references it changes. */
export function moveAfterWriteError(
  move: MoveRangeOperation,
  earlier: readonly (PrimitiveOperation | MoveRangeOperation)[],
  nameOf: (sheetId: string) => string,
): string | null {
  const { sheetId, sourceSheetId = sheetId } = move
  const [from, to] = [parseRange(move.source), copyTargetBounds(move)]
  const step = moveOf(
    { kind: 'move-range', from, to, toSheet: nameOf(sheetId) },
    nameOf(sourceSheetId),
  )!
  for (const op of earlier) {
    const cell = op.op === 'set_cell' || op.op === 'set_formula' || op.op === 'clear_cell'
    if (!cell && op.op !== 'format_range') continue
    const at = cell ? op.address : op.range
    const area = parseRange(at)
    if (
      (op.sheetId === sourceSheetId && areasOverlap(area, from)) ||
      (op.sheetId === sheetId && areasOverlap(area, to)) ||
      (op.op === 'set_formula' && moveFormula(op.formula, nameOf(op.sheetId), step) !== op.formula)
    )
      return (
        `move_range ${move.source} to ${move.target} comes after an op that writes or formats ${at}, ` +
        'which touches or reads the moved cells — cell writes and formats apply after moves. Put the ' +
        'move first, with later addresses as they are after it, or propose it in a separate batch after this one.'
      )
  }
  return null
}

const PIVOT_GATED_OPS = new Set([
  'insert_rows',
  'delete_rows',
  'insert_cols',
  'delete_cols',
  'merge_cells',
  'unmerge_cells',
  'subtotal',
])
const FILTER_GATED_OPS = new Set([
  'set_filter',
  'clear_filter',
  'reapply_filter',
  'set_filter_criteria',
])
/// Ops that move or merge cells, which a large worksheet cannot be saved with.
const LARGE_SHEET_GATED_OPS = new Set([
  ...['insert_rows', 'delete_rows', 'insert_cols', 'delete_cols', 'insert_cells', 'delete_cells'],
  ...['merge_cells', 'unmerge_cells', 'move_range', 'sort_range', 'subtotal'],
])
/// Ops that only rewrite workbook.xml, never the sheet's own part.
const SHEET_PART_EXEMPT_OPS = new Set([
  'rename_sheet',
  'move_sheet',
  'set_sheet_hidden',
  'delete_sheet',
])

/** Mirrors the BeforeCommandExecute gates (App.tsx) that silently cancel the
 * facade commands these ops dispatch: checked at propose time and re-checked
 * at apply time so a gated op fails with a model-facing error instead of the
 * tool reporting success on a cancelled command. */
export function lazyGateError(
  state: LazyWorkbookState,
  operation: WorkbookOperation | PrimitiveOperation,
): string | null {
  return lazyGateFailure(state, operation)?.reason ?? null
}

/** A copy or move of values over pictures in cells. A plan asks before the operation becomes writes of
 *  single cells, which do not say what they came from. */
export function cellPicturesFailure(
  state: LazyWorkbookState,
  operation: WorkbookOperation | PrimitiveOperation,
): GateFailure | null {
  const block = operation.op === 'move_range' || operation.op === 'copy_range'
  if (
    (!block && operation.op !== 'sort_range' && operation.op !== 'remove_duplicates') ||
    !holdsCellPictures(
      state,
      (block && operation.sourceSheetId) || operation.sheetId,
      parseRange(block ? operation.source : operation.range),
    )
  )
    return null
  return {
    reason: `${operation.op} would lose the pictures placed in cells of the range — leave those cells out.`,
    messageKey: 'appCellPicturesNoMove',
  }
}

export function lazyGateFailure(
  state: LazyWorkbookState,
  operation: WorkbookOperation | PrimitiveOperation,
): GateFailure | null {
  const sheetId =
    'sheetId' in operation && typeof operation.sheetId === 'string' ? operation.sheetId : undefined
  if (sheetId === undefined) return null
  const isAddedSheet = state.editJournal.sheets.added.has(sheetId)
  // Ops that write inside the worksheet part are unsavable when its XML is
  // above the gateway patch cap; fail here so Apply never succeeds against
  // a save that must fail. Workbook-level ops (rename/move/hide/delete a
  // sheet) only rewrite workbook.xml and stay allowed. add_pivot reads
  // `sheetId` and bakes its output onto `targetSheetId` — gate that one on
  // the write target.
  const writeSheetId = operation.op === 'add_pivot' ? (operation.targetSheetId ?? sheetId) : sheetId
  if (
    !state.editJournal.sheets.added.has(writeSheetId) &&
    !SHEET_PART_EXEMPT_OPS.has(operation.op)
  ) {
    const failure = sheetPartFailure(state, writeSheetId, operation.op)
    if (failure) return failure
  }
  if (LARGE_SHEET_GATED_OPS.has(operation.op)) {
    const from = operation.op === 'move_range' ? operation.sourceSheetId : undefined
    const failure =
      largeSheetFailure(state, sheetId) ?? (from ? largeSheetFailure(state, from) : null)
    if (failure) return failure
  }
  // The App's BeforeCommandExecute gate on Text to Columns and the range
  // shifts: content rewrites need every row in the grid, with live formulas.
  // In value mode file formulas live outside the grid, so a sort would
  // write them back as constants.
  if (
    (operation.op === 'sort_range' ||
      operation.op === 'text_to_columns' ||
      operation.op === 'insert_cells' ||
      operation.op === 'delete_cells' ||
      operation.op === 'subtotal' ||
      operation.op === 'goal_seek') &&
    !isWholeInGrid(state, sheetId)
  )
    return wholeGridFailure(operation.op)
  if (operation.op === 'move_range') {
    const { sourceSheetId = sheetId } = operation
    const source = state.editJournal.sheets.added.has(sourceSheetId)
      ? null
      : sheetPartFailure(state, sourceSheetId, operation.op)
    if (source) return source
    if (!isWholeInGrid(state, sourceSheetId) || !isWholeInGrid(state, sheetId))
      return {
        reason:
          'move_range needs the whole workbook loaded with live formulas — retry after loading completes. ' +
          'In a workbook too large to load fully use copy_range, then clear_range on the source in the next batch.',
      }
    const to = copyTargetBounds(operation)
    if (
      pivotAreas(state, sourceSheetId).length > 0 ||
      pivotAreas(state, sheetId).some((area) => areasOverlap(area, to))
    )
      return {
        reason:
          'move_range cannot take cells from a sheet with a PivotTable or put them over one. ' +
          'Use copy_range to cells outside the PivotTable, then clear_range on the source in the next batch.',
      }
  }
  const pictures = cellPicturesFailure(state, operation)
  if (pictures) return pictures
  if (
    (operation.op === 'insert_cells' || operation.op === 'delete_cells') &&
    pivotAreas(state, sheetId).length > 0
  ) {
    return {
      reason: `${operation.op} is blocked on a sheet with a PivotTable: shifting cells would desync the pivot output.`,
      messageKey: 'appPivotSheetNoMove',
    }
  }
  const sourceFailure = pivotSourceFailure(
    state,
    sheetId,
    operation.op,
    operation.op === 'delete_rows'
      ? [{ axis: 'row', at: operation.row - 1, count: operation.count }]
      : [],
  )
  if (sourceFailure) return sourceFailure
  if (PIVOT_GATED_OPS.has(operation.op)) {
    const lines =
      operation.op === 'insert_rows' || operation.op === 'delete_rows'
        ? [
            {
              axis: 'row' as const,
              at: operation.row - 1,
              count: operation.op === 'insert_rows' ? operation.count : -operation.count,
            },
          ]
        : operation.op === 'insert_cols' || operation.op === 'delete_cols'
          ? [
              {
                axis: 'column' as const,
                at: columnIndex(operation.column),
                count: operation.op === 'insert_cols' ? operation.count : -operation.count,
              },
            ]
          : undefined
    const failure = pivotSheetFailure(state, sheetId, lines)
    if (failure) return failure
    if (operation.op === 'merge_cells') {
      // The save gateway refuses this (shiftTablePart); fail before the merge
      // is journaled, or every later edit is held hostage by an unsavable one.
      const table = tableOverlapping(state, sheetId, parseRange(operation.range))
      if (table !== null) {
        return {
          reason:
            `Merging cells over table "${table}" is not supported. ` +
            'Merge outside the table range, or convert the table to a plain range first.',
          messageKey: 'appMergeOverTable',
        }
      }
    }
    // of rows only the grid knows which a filter keeps: execute-op.ts asks
    if (operation.op === 'delete_cols')
      return tableLinesFailure(state, sheetId, [
        { axis: 'column', at: columnIndex(operation.column), count: operation.count },
      ])
    return null
  }
  if (FILTER_GATED_OPS.has(operation.op)) {
    if (!isWholeInGrid(state, sheetId)) {
      return state.formulaMode
        ? {
            reason:
              'Filter changes need the workbook fully loaded — it is still loading; retry after loading completes.',
            messageKey: 'appFullLoadRunning',
          }
        : {
            reason:
              'Filter changes need the fully-loaded mode — this workbook is too large and streams partially, so filters cannot be edited.',
          }
    }
    // A table keeps its own filter; the save refuses a sheet auto-filter that reaches beyond
    // one. Re-checked per op at apply time, so a table earlier in the batch counts.
    if (operation.op === 'set_filter') {
      const table = tableOverlapping(state, sheetId, parseRange(operation.range), true)
      if (table !== null) {
        return {
          reason:
            `The range overlaps table "${table}", which has its own filter — a sheet auto-filter ` +
            'cannot reach beyond a table. Filter a range in the table or outside it.',
        }
      }
    }
    return null
  }
  // Same data-dependency gate as the ribbon's Remove Duplicates: partially
  // streamed rows would dedupe against data that is not in the grid.
  if (operation.op === 'remove_duplicates' && !isWholeInGrid(state, sheetId)) {
    return {
      reason:
        'Remove Duplicates needs the whole workbook loaded — retry after loading completes; a workbook too large to load fully cannot remove duplicates.',
      messageKey: 'appDedupeNeedsFullLoad',
    }
  }
  // while a smaller workbook loads, the copy waits
  if (operation.op === 'duplicate_sheet' && !isAddedSheet && !state.formulaMode) {
    return {
      reason:
        'Duplicating a sheet needs the fully-loaded mode — this workbook is too large and streams partially.',
      messageKey: 'appDuplicateNeedsFullLoad',
    }
  }
  const formats =
    operation.op === 'add_conditional_format' || operation.op === 'clear_conditional_formats'
  if (
    (formats || operation.op === 'set_data_validation') &&
    !isAddedSheet &&
    !(formats ? state.appliedCfSheets : state.appliedDvSheets).has(sheetId)
  ) {
    return {
      reason: `This sheet's ${formats ? 'conditional-format' : 'data-validation'} rules are still being indexed — retry after workbook indexing completes.`,
      messageKey: 'appSheetStillIndexing',
    }
  }
  return null
}

/** Model-facing reasons for the Edit PivotTable refusals. */
const PIVOT_EDIT_REFUSALS: Partial<Record<StringKey, string>> = {
  appPivotNoCacheDef: 'the pivot has no cache definition, so its layout cannot be rebuilt',
  appPivotDefNotLoadedSave:
    'the pivot definition is still loading or could not be read — retry shortly, or save and reopen',
  appPivotEditHasFeatures:
    'the pivot has report filters, calculated fields, groupings or filters, which editing would drop',
  appPivotEditValuesOnRows: 'the pivot shows its values on rows',
  appPivotEditAggUnsupported: 'the pivot uses a summary other than sum, count, average, max or min',
}

/** The pivot an edit_pivot op names and its edit context, or why it cannot be edited. */
export function editPivotTarget(
  state: LazyWorkbookState,
  runtime: UniverRuntime | null,
  op: { sheetId: string; cell: string },
): { context: PivotEditContext } | { error: string } {
  const cell = parseAddress(op.cell)
  const found = findPivotAt(state, op.sheetId, {
    startRow: cell.row,
    endRow: cell.row,
    startColumn: cell.column,
    endColumn: cell.column,
  })
  if (!found) return { error: `edit_pivot: ${op.cell} is not inside a pivot table on this sheet.` }
  const target = pivotEditTarget(state, runtime, found)
  if ('refusal' in target) {
    const reason =
      target.refusal === 'appPivotEditUnsupported'
        ? `the pivot uses features the editor cannot rebuild: ${target.params?.reasons ?? ''}`
        : target.refusal === 'appPivotSourceSheetNotFound'
          ? `its source sheet "${target.params?.name ?? ''}" is missing`
          : (PIVOT_EDIT_REFUSALS[target.refusal] ?? t(target.refusal))
    return { error: `edit_pivot: the pivot at ${op.cell} cannot be edited — ${reason}.` }
  }
  return { context: target.context }
}
