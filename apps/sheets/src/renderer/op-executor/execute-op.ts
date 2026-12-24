// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** One structural / layout / range-level op against the live workbook (op-executor.ts). */
import { say } from '../journal-places'
import { ICommandService } from '@univerjs/core'
import { SplitDelimiterEnum } from '@univerjs/sheets'
import { customFilters } from '@gladoffice/sheets-core/filter-conditions'
import {
  nextSheetName,
  applyAiTableAdd,
  applyAiTableRowAdd,
  applyAiTableColumnAdd,
  applyAiTableRowDelete,
  applyAiTableColumnDelete,
  applyAiTableDelete,
  applyAiPivotAdd,
} from '../workbook-ops'
import {
  columnIndex,
  parseRange,
  parseAddress,
  columnLabel,
  formatAddress,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { removeDuplicateRows } from '../remove-duplicates'
import { applyOutline, insertSubtotals } from '../data-tools-actions'
import { setWorkbookStructureLock, setAllowEditRanges } from '../protection-actions'
import { applyWorkbookTheme, restyleForTheme } from '../workbook-theme'
import {
  isManualCalculation,
  setManualCalculation,
  calculateNow,
  calculateSheet,
} from '../calc-options'
import { type GoalSeekResult, solveGoalSeek } from '../goal-seek'
import { themeSchemes } from '../themes'
import { type StringKey, t } from '../i18n/locale'
import { cellsCommandId } from '../insert-delete-cells'
import {
  ensureTextToColumns,
  type SplitTextToColumnsParams,
  SPLIT_TEXT_TO_COLUMNS_ID,
} from '../text-to-columns'
import {
  recordSparklineAdd,
  removeSparklineAdd,
  journalSize,
  recordSheetProtection,
  type PageSetupJournalState,
  recordPageSetup,
  type HeaderFooterParts,
  recordHyperlinkEdit,
} from '../edit-journal'
import { refreshPivotTables } from '../pivot-actions'
import { holdsVisuals } from '../univer-state'
import { lazyGateFailure, editPivotTarget, tableOverlapping } from '../plan-operations'
import {
  absRangeRef,
  queueSparklineInstall,
  pushVisualUndo,
  applyAiHyperlink,
  protectSheetGuard,
  applyFilterCriteria,
  applyAiConditionalFormat,
  applyAiDataValidation,
} from '../univer-sync'
import {
  insertAiChartVisual,
  insertAiShapeVisual,
  applyAiShapeEdit,
  insertAiImageVisual,
  buildAiChartEdit,
} from '../visual-actions'
import type { PlannedOp, OpRun } from './types'
import { executeClearRange, executeFillRange } from './range-fill'
import { executeCopyRange } from './range-copy'
import { executeAutofit } from './autofit'
import { executeConvertToValues, executeFindReplace, executeSortRange } from './range-rewrite'

/** The DSL's outline actions as the ribbon's. */
const OUTLINE_ACTIONS = {
  group: 'group',
  ungroup: 'ungroup',
  hide_detail: 'hide-detail',
  show_detail: 'show-detail',
} as const

/** Model-facing reasons for the Subtotal dialog's refusals. */
const SUBTOTAL_REFUSALS: Partial<Record<StringKey, string>> = {
  appSelectRangeWithHeader: 'subtotal needs a header row and at least one data row.',
  appRangeNoDataRows: 'subtotal needs a header row and at least one data row.',
  appSubtotalTooManyGroups: 'subtotal makes at most 200 groups — sort or narrow the range first.',
}

/** Model-facing reasons for the Goal Seek dialog's refusals. */
function goalSeekReason(error: unknown, op: { setCell: string; byCell: string }): string {
  const message = error instanceof Error ? error.message : ''
  if (message === t('appGoalSeekNeedsFormula'))
    return `goal_seek: ${op.setCell} must hold a formula.`
  if (message === t('appGoalSeekByCellNotNumber'))
    return `goal_seek: ${op.byCell} must hold a number or nothing (not a formula or text).`
  if (message === t('appGoalSeekTargetNotNumber'))
    return `goal_seek: the formula in ${op.setCell} does not give a number.`
  return message || 'goal_seek failed.'
}

/** text_to_columns delimiters as Univer's SplitDelimiterEnum. */
const SPLIT_DELIMITERS = {
  tab: SplitDelimiterEnum.Tab,
  comma: SplitDelimiterEnum.Comma,
  semicolon: SplitDelimiterEnum.Semicolon,
  space: SplitDelimiterEnum.Space,
  custom: SplitDelimiterEnum.Custom,
} as const

/** One structural / layout / range-level op against the live workbook. */
export async function executeOp(op: PlannedOp, run: OpRun): Promise<void> {
  const { ctx, workbook, sheetById, imageData, notices } = run
  const { runtime, state, lazyWorkbookRef, setPendingEdits } = ctx
  // BeforeCommandExecute gates cancel commands silently; re-check them
  // here so a gated op fails loud instead of reporting success.
  const gate = lazyGateFailure(state, op)
  if (gate) throw new Error(run.userFacing && gate.messageKey ? t(gate.messageKey) : gate.reason)
  if (op.op === 'insert_rows') sheetById(op.sheetId).insertRowsBefore(op.row - 1, op.count)
  else if (op.op === 'delete_rows') sheetById(op.sheetId).deleteRows(op.row - 1, op.count)
  else if (op.op === 'insert_cols')
    sheetById(op.sheetId).insertColumnsBefore(columnIndex(op.column), op.count)
  else if (op.op === 'delete_cols')
    sheetById(op.sheetId).deleteColumns(columnIndex(op.column), op.count)
  else if (op.op === 'add_sheet') {
    // A UI caller picks its SheetN before the queue turn; re-derive against
    // the live list so two quick clicks cannot collide.
    const taken = workbook.getSheets().map((sheet) => sheet.getSheetName())
    const name =
      run.userFacing && taken.some((existing) => existing.toLowerCase() === op.name.toLowerCase())
        ? nextSheetName(taken)
        : op.name
    workbook.insertSheet(
      name,
      op.rows !== undefined || op.columns !== undefined
        ? {
            sheet: {
              ...(op.rows !== undefined ? { rowCount: op.rows } : {}),
              ...(op.columns !== undefined ? { columnCount: op.columns } : {}),
            },
          }
        : undefined,
    )
  } else if (op.op === 'delete_sheet') workbook.deleteSheet(op.sheetId)
  else if (op.op === 'merge_cells') sheetById(op.sheetId).getRange(op.range).merge()
  else if (op.op === 'unmerge_cells') sheetById(op.sheetId).getRange(op.range).breakApart()
  else if (op.op === 'set_row_height') {
    sheetById(op.sheetId).setRowHeights(
      op.row - 1,
      op.count,
      Math.round((op.heightPoints * 96) / 72),
    )
  } else if (op.op === 'set_col_width') {
    sheetById(op.sheetId).setColumnWidths(columnIndex(op.column), op.count, Math.round(op.widthPx))
  } else if (op.op === 'autofit_col_width' || op.op === 'autofit_row_height') {
    await executeAutofit(op, run)
  } else if (op.op === 'set_rows_hidden') {
    if (op.hidden) sheetById(op.sheetId).hideRows(op.row - 1, op.count)
    else sheetById(op.sheetId).showRows(op.row - 1, op.count)
  } else if (op.op === 'set_cols_hidden') {
    if (op.hidden) sheetById(op.sheetId).hideColumns(columnIndex(op.column), op.count)
    else sheetById(op.sheetId).showColumns(columnIndex(op.column), op.count)
  } else if (op.op === 'duplicate_sheet') {
    if (!workbook) throw new Error(t('appNoWorkbookOpen'))
    const copy = workbook.duplicateSheet(sheetById(op.sheetId))
    run.markApplied()
    if (op.name) copy.setName(op.name)
    if (holdsVisuals(state, op.sheetId))
      notices.push(`duplicate_sheet: ${t('appDuplicateVisuals')}`)
  } else if (op.op === 'set_sheet_hidden') {
    if (op.hidden) sheetById(op.sheetId).hideSheet()
    else sheetById(op.sheetId).showSheet()
  } else if (op.op === 'move_sheet') {
    if (!workbook) throw new Error(t('appNoWorkbookOpen'))
    workbook.moveSheet(sheetById(op.sheetId), op.position - 1)
  } else if (op.op === 'add_sparkline') {
    const target = workbook?.getSheetBySheetId(op.sheetId)
    if (!target) throw new Error(`Unknown sheet: ${op.sheetId}`)
    const bounds = parseRange(op.dataRange)
    const rows = Math.min(bounds.endRow - bounds.startRow + 1, 200)
    const base =
      op.targetCell === undefined
        ? { row: bounds.startRow, column: bounds.endColumn + 1 }
        : parseAddress(op.targetCell)
    const sheetName = target.getSheetName()
    const cells = Array.from({ length: rows }, (_, offset) => ({
      cell: `${columnLabel(base.column)}${base.row + offset + 1}`,
      sourceRef: absRangeRef(
        sheetName,
        `${columnLabel(bounds.startColumn)}${bounds.startRow + offset + 1}` +
          `:${columnLabel(bounds.endColumn)}${bounds.startRow + offset + 1}`,
      ),
    }))
    const entry = {
      id: `sparkline-${Date.now().toString(36)}-${state.editJournal.sparklineAdds.length + 1}`,
      sheetId: op.sheetId,
      type: op.type,
      ...(op.color === undefined ? {} : { color: op.color }),
      cells,
    }
    recordSparklineAdd(state.editJournal, entry)
    const refreshSparklines = (): void => {
      setPendingEdits(journalSize(state.editJournal))
      queueSparklineInstall(
        runtime,
        lazyWorkbookRef,
        ctx.sparklineDisposablesRef,
        ctx.sparklineTimerRef,
      )
    }
    // One undo step, as the ribbon's Insert › Sparklines takes (sheets-agent.md, Undo).
    pushVisualUndo(runtime, {
      undo: () => {
        removeSparklineAdd(state.editJournal, entry.id)
        refreshSparklines()
      },
      redo: () => {
        recordSparklineAdd(state.editJournal, entry)
        refreshSparklines()
      },
    })
    refreshSparklines()
  } else if (op.op === 'delete_visual') {
    const visual = [...state.file.visuals, ...state.editJournal.visualAdds].find(
      (candidate) => candidate.id === op.visualId || candidate.chartPath === op.visualId,
    )
    if (!visual) throw new Error(`Unknown visual: ${op.visualId}`)
    ctx.shapeEditRef.current(visual.id, { remove: true })
  } else if (op.op === 'delete_table') {
    await applyAiTableDelete(runtime, state, op)
    setPendingEdits(journalSize(state.editJournal))
  } else if (op.op === 'add_chart') {
    await insertAiChartVisual(
      ctx.visualContext(),
      runtime,
      state,
      op,
      run.assertCurrent,
      run.markApplied,
    )
    return
  } else if (op.op === 'add_shape') {
    insertAiShapeVisual(ctx.visualContext(), runtime, state, op)
  } else if (op.op === 'edit_shape') {
    applyAiShapeEdit(ctx.visualContext(), runtime, state, op)
  } else if (op.op === 'add_image') {
    const image = imageData.get(op.path)
    if (!image) throw new Error(t('appImageNotLoaded', { path: op.path }))
    insertAiImageVisual(ctx.visualContext(), runtime, state, op, image)
  } else if (op.op === 'add_table') {
    applyAiTableAdd(runtime, state, op)
  } else if (op.op === 'add_table_row') {
    applyAiTableRowAdd(runtime, state, op)
  } else if (op.op === 'add_table_column') {
    applyAiTableColumnAdd(runtime, state, op)
  } else if (op.op === 'delete_table_row') {
    applyAiTableRowDelete(runtime, state, op)
  } else if (op.op === 'delete_table_column') {
    applyAiTableColumnDelete(runtime, state, op)
  } else if (op.op === 'add_pivot') {
    applyAiPivotAdd(runtime, state, op)
  } else if (op.op === 'edit_pivot') {
    // The Edit PivotTable dialog's apply (pivot-actions.ts): a relayout of the
    // file pivot over its own source. Its bookkeeping (cache refresh, the new
    // definition for the save, the output's bounds) gets an undo step; the
    // grid writes undo natively.
    const target = editPivotTarget(state, runtime, op)
    if ('error' in target) throw new Error(target.error)
    const { context } = target
    const sheetMeta = state.file.sheets.find((sheet) => sheet.id === context.targetSheetId)
    const range = sheetMeta?.pivotRanges.find(
      (candidate) =>
        candidate.startRow === context.oldBounds.startRow &&
        candidate.startColumn === context.oldBounds.startColumn &&
        candidate.endRow === context.oldBounds.endRow &&
        candidate.endColumn === context.oldBounds.endColumn,
    )
    const meta = sheetMeta?.pivotTables.find((entry) => entry.path === context.pivotPath)
    const snapshot = () => ({
      refreshed: state.editJournal.pivotCacheRefresh.has(context.cachePath),
      update: state.editJournal.pivotRefreshUpdates.get(context.cachePath),
      definition: state.pivotDefinitions.get(context.pivotPath),
      end: range ? { row: range.endRow, column: range.endColumn } : null,
      outputRef: meta?.outputRef,
    })
    const before = snapshot()
    applyAiPivotAdd(
      runtime,
      state,
      {
        op: 'add_pivot',
        sheetId: context.sourceSheetId,
        ...(context.targetSheetId === context.sourceSheetId
          ? {}
          : { targetSheetId: context.targetSheetId }),
        sourceRange: context.sourceRange,
        targetCell: formatAddress(context.oldBounds.startRow, context.oldBounds.startColumn),
        rowFields: op.rowFields,
        ...(op.columnField === undefined ? {} : { columnField: op.columnField }),
        values: op.values,
        ...(op.groupings === undefined ? {} : { groupings: op.groupings }),
        ...(op.filters === undefined ? {} : { filters: op.filters }),
      },
      {
        pivotPath: context.pivotPath,
        cachePath: context.cachePath,
        oldBounds: context.oldBounds,
      },
    )
    const after = snapshot()
    const restore = (to: typeof before) => () => {
      say(state.editJournal, op.sheetId, 'a pivot table')
      if (to.refreshed) state.editJournal.pivotCacheRefresh.add(context.cachePath)
      else state.editJournal.pivotCacheRefresh.delete(context.cachePath)
      if (to.update) state.editJournal.pivotRefreshUpdates.set(context.cachePath, to.update)
      else state.editJournal.pivotRefreshUpdates.delete(context.cachePath)
      if (to.definition) state.pivotDefinitions.set(context.pivotPath, to.definition)
      else state.pivotDefinitions.delete(context.pivotPath)
      if (range && to.end) {
        range.endRow = to.end.row
        range.endColumn = to.end.column
      }
      if (meta && to.outputRef !== undefined) meta.outputRef = to.outputRef
      if (lazyWorkbookRef.current === state) setPendingEdits(journalSize(state.editJournal))
    }
    pushVisualUndo(runtime, { undo: restore(before), redo: restore(after) })
    setPendingEdits(journalSize(state.editJournal))
  } else if (op.op === 'set_hyperlink') {
    // The cell's link style undoes natively; the target lives in the journal and the
    // loaded-link index, so the op takes an undo step for them (sheets-agent.md, Undo).
    const cell = parseAddress(op.address)
    const key = `${cell.row}:${cell.column}`
    const linkState = () => ({
      journal: state.editJournal.hyperlinks.get(op.sheetId)?.has(key)
        ? { target: state.editJournal.hyperlinks.get(op.sheetId)!.get(key) ?? null }
        : null,
      loaded: state.hyperlinkTargets.get(op.sheetId)?.get(key),
    })
    const before = linkState()
    applyAiHyperlink(state, sheetById(op.sheetId), op)
    const after = linkState()
    const restoreLink = (value: ReturnType<typeof linkState>) => () => {
      const journal = state.editJournal.hyperlinks.get(op.sheetId)
      if (value.journal)
        recordHyperlinkEdit(
          state.editJournal,
          op.sheetId,
          cell.row,
          cell.column,
          value.journal.target,
        )
      else {
        journal?.delete(key)
        say(state.editJournal, op.sheetId, `${op.address} link`)
      }
      const loaded = state.hyperlinkTargets.get(op.sheetId)
      if (value.loaded === undefined) loaded?.delete(key)
      else if (loaded) loaded.set(key, value.loaded)
      else state.hyperlinkTargets.set(op.sheetId, new Map([[key, value.loaded]]))
      if (lazyWorkbookRef.current === state) setPendingEdits(journalSize(state.editJournal))
    }
    pushVisualUndo(runtime, { undo: restoreLink(before), redo: restoreLink(after) })
  } else if (op.op === 'protect_sheet') {
    const guard = protectSheetGuard(state, op.sheetId, op.protected)
    if (guard) throw new Error(guard)
    const original = state.sheetProtections.get(op.sheetId)?.protected ?? false
    const before = state.editJournal.sheetProtection.get(op.sheetId)
    recordSheetProtection(state.editJournal, op.sheetId, op.protected, original)
    const after = state.editJournal.sheetProtection.get(op.sheetId)
    const restore = (desired: boolean | undefined) => () => {
      say(state.editJournal, op.sheetId, 'its protection')
      if (desired === undefined) state.editJournal.sheetProtection.delete(op.sheetId)
      else state.editJournal.sheetProtection.set(op.sheetId, desired)
      if (lazyWorkbookRef.current === state) setPendingEdits(journalSize(state.editJournal))
    }
    pushVisualUndo(runtime, { undo: restore(before), redo: restore(after) })
    run.markApplied()
    return
  } else if (op.op === 'set_filter') {
    const target = sheetById(op.sheetId)
    const existing = target.getFilter()
    if (existing) {
      existing.remove()
      // Only count a verified removal — the remove command can be
      // cancelled by an edit gate.
      if (target.getFilter()) throw new Error(t('appAutoFilterRemoveFailed'))
      run.markApplied()
    }
    if (!target.getRange(op.range).createFilter()) {
      throw new Error(t('appAutoFilterCreateFailed'))
    }
  } else if (op.op === 'clear_filter') {
    const target = sheetById(op.sheetId)
    target.getFilter()?.remove()
    if (target.getFilter()) {
      throw new Error(t('appAutoFilterRemoveFailed'))
    }
  } else if (op.op === 'set_filter_criteria') {
    const target = sheetById(op.sheetId)
    if (!target.getFilter()) {
      const column = columnIndex(op.column)
      const table = tableOverlapping(state, op.sheetId, {
        startRow: 0,
        endRow: target.getMaxRows() - 1,
        startColumn: column,
        endColumn: column,
      })
      if (table !== null) {
        throw new Error(
          `Column ${op.column} is in table "${table}", whose own filter cannot be set yet, and ` +
            'a sheet auto-filter cannot overlap a table. Nothing was filtered.',
        )
      }
    }
    applyFilterCriteria(
      target,
      op.column,
      op.conditions
        ? { customs: customFilters(op.conditions) }
        : op.values
          ? { values: op.values }
          : null,
    )
  } else if (op.op === 'add_conditional_format') {
    applyAiConditionalFormat(sheetById(op.sheetId), op)
  } else if (op.op === 'clear_conditional_formats') {
    const target = sheetById(op.sheetId)
    const area = op.range === undefined ? null : parseRange(op.range)
    for (const rule of target.getConditionalFormattingRules()) {
      if (area && !rule.ranges.some((range) => areasOverlap(range, area))) continue
      if (rule.cfId) {
        target.deleteConditionalFormattingRule(rule.cfId)
        run.markApplied()
      }
    }
  } else if (op.op === 'set_data_validation') {
    applyAiDataValidation(runtime, sheetById(op.sheetId), op, state.file.date1904 === true)
  } else if (op.op === 'add_defined_name') {
    if (!workbook) throw new Error(t('appNoWorkbookOpen'))
    workbook.insertDefinedName(op.name, op.ref)
  } else if (op.op === 'delete_defined_name') {
    if (!workbook) throw new Error(t('appNoWorkbookOpen'))
    workbook.deleteDefinedName(op.name)
  } else if (op.op === 'set_page_setup') {
    sheetById(op.sheetId)
    const hadPrior = state.editJournal.pageSetup.has(op.sheetId)
    const prior = { ...(state.editJournal.pageSetup.get(op.sheetId) ?? {}) }
    const patch: PageSetupJournalState = {}
    if (op.orientation !== undefined) patch.orientation = op.orientation
    if (op.paperSize !== undefined) patch.paperSize = op.paperSize
    if (op.margins !== undefined) patch.margins = op.margins
    if (op.printGridlines !== undefined) patch.printGridlines = op.printGridlines
    if (op.printHeadings !== undefined) patch.printHeadings = op.printHeadings
    if (op.printArea !== undefined) patch.printArea = op.printArea
    if (op.printTitles !== undefined) patch.printTitles = op.printTitles
    if (op.header !== undefined) patch.header = headerFooterParts(op.header)
    if (op.footer !== undefined) patch.footer = headerFooterParts(op.footer)
    if (op.rowBreaks !== undefined) patch.rowBreaks = op.rowBreaks
    if (op.colBreaks !== undefined) patch.colBreaks = op.colBreaks
    // Scale and fit-to-page are exclusive; whichever the op sets wins,
    // and a fit on one axis keeps the other axis' prior value.
    if (op.scale !== undefined) {
      patch.scale = op.scale
      patch.fitToPage = false
    } else if (op.fitToWidth !== undefined || op.fitToHeight !== undefined) {
      patch.fitToWidth = op.fitToWidth ?? prior.fitToWidth ?? 0
      patch.fitToHeight = op.fitToHeight ?? prior.fitToHeight ?? 0
      patch.fitToPage = patch.fitToWidth > 0 || patch.fitToHeight > 0
    }
    recordPageSetup(state.editJournal, op.sheetId, patch)
    // One undo step, as every op (sheets-agent.md, Undo): restore the sheet's journal state.
    const after = state.editJournal.pageSetup.get(op.sheetId)
    const restorePageSetup = (value: PageSetupJournalState | undefined) => () => {
      say(state.editJournal, op.sheetId, `page and view: ${JSON.stringify(value ?? {})}`)
      if (value === undefined) state.editJournal.pageSetup.delete(op.sheetId)
      else state.editJournal.pageSetup.set(op.sheetId, { ...value })
      if (lazyWorkbookRef.current === state) setPendingEdits(journalSize(state.editJournal))
    }
    pushVisualUndo(runtime, {
      undo: restorePageSetup(hadPrior ? prior : undefined),
      redo: restorePageSetup(after),
    })
  } else if (op.op === 'set_freeze') {
    // Journaled by the set-frozen mutation listener.
    const target = sheetById(op.sheetId)
    if (op.rows === 0 && op.columns === 0) {
      target.cancelFreeze()
    } else {
      target.setFreeze({
        startRow: op.rows > 0 ? op.rows : -1,
        startColumn: op.columns > 0 ? op.columns : -1,
        xSplit: op.columns,
        ySplit: op.rows,
      })
    }
  } else if (op.op === 'refresh_pivot') {
    refreshPivotTables(ctx.pivotContext(), op.sheetId)
  } else if (op.op === 'clear_range') {
    await executeClearRange(op, run)
    return
  } else if (op.op === 'fill_range') {
    await executeFillRange(op, run)
    return
  } else if (op.op === 'copy_range') {
    await executeCopyRange(op, run)
    return
  } else if (op.op === 'convert_to_values') {
    await executeConvertToValues(op, run)
    return
  } else if (op.op === 'find_replace') {
    await executeFindReplace(op, run)
    return
  } else if (op.op === 'sort_range') {
    await executeSortRange(op, run)
    return
  } else if (op.op === 'text_to_columns') {
    // The ribbon's Text to Columns command (text-to-columns.ts), addressed
    // to the op's sheet instead of the selection.
    sheetById(op.sheetId)
    const bounds = parseRange(op.range)
    const commands = runtime.univer.__getInjector().get(ICommandService)
    ensureTextToColumns(commands)
    const params: SplitTextToColumnsParams = {
      unitId: workbook.getId(),
      subUnitId: op.sheetId,
      range: bounds,
      delimiter: SPLIT_DELIMITERS[op.delimiter],
      ...(op.custom === undefined ? {} : { customDelimiter: op.custom }),
      ...(op.treatConsecutiveAsOne ? { treatMultipleDelimitersAsOne: true } : {}),
      date1904: state?.file.date1904 === true,
    }
    if (!(await commands.executeCommand(SPLIT_TEXT_TO_COLUMNS_ID, params))) {
      throw new Error(`text_to_columns could not split ${op.range}.`)
    }
  } else if (op.op === 'insert_cells' || op.op === 'delete_cells') {
    // Home › Insert/Delete Cells with a shift: Univer's range-shift commands
    // act on the active sheet, so the op's sheet becomes active first.
    const target = sheetById(op.sheetId)
    if (workbook.getActiveSheet().getSheetId() !== op.sheetId) workbook.setActiveSheet(target)
    const commands = runtime.univer.__getInjector().get(ICommandService)
    const choice =
      op.shift === 'right' || op.shift === 'left' ? 'shift-horizontal' : 'shift-vertical'
    const mode = op.op === 'insert_cells' ? 'insert' : 'delete'
    if (
      !(await commands.executeCommand(cellsCommandId(mode, choice), {
        range: parseRange(op.range),
      }))
    ) {
      throw new Error(
        `${op.op} ${op.range} was refused — merged cells, a table or an array formula across the shifted cells can block it.`,
      )
    }
  } else if (op.op === 'set_calculation_mode') {
    // Formulas › Calculation Options (calc-options.ts): session state, with
    // an undo step; back to automatic recalculates, as in Excel.
    const before = isManualCalculation(runtime)
    const manual = op.mode === 'manual'
    const apply = (to: boolean) => () => {
      setManualCalculation(runtime, to)
      if (!to) calculateNow(runtime)
    }
    apply(manual)()
    if (before !== manual) pushVisualUndo(runtime, { undo: apply(before), redo: apply(manual) })
  } else if (op.op === 'calculate') {
    // Formulas › Calculate Now / Calculate Sheet.
    if (op.sheetId === undefined) calculateNow(runtime)
    else calculateSheet(runtime, sheetById(op.sheetId))
  } else if (op.op === 'goal_seek') {
    // Data › What-If Analysis › Goal Seek (goal-seek.ts): each guess is a
    // journaled write; inside the batch they are one undo step.
    let result: GoalSeekResult
    try {
      result = await solveGoalSeek(runtime, op, sheetById(op.sheetId), run)
    } catch (error) {
      throw new Error(goalSeekReason(error, op), { cause: error })
    }
    if (!result.found) {
      throw new Error(
        `goal_seek found no solution: ${op.byCell} = ${result.solution} gives ${result.reached} after ${result.iterations} steps; ${op.byCell} keeps its value.`,
      )
    }
    notices.push(
      `goal_seek: ${op.setCell} = ${result.reached} with ${op.byCell} = ${result.solution} (${result.iterations} steps)`,
    )
  } else if (op.op === 'set_theme') {
    // Page Layout › Themes (page-layout-actions.ts), with an undo step that
    // restores the palette, fonts, styles and the journaled scheme.
    const { colors, fonts } = themeSchemes(op)
    const snapshot = () => ({
      journal: { ...state.editJournal.theme },
      themeColors: state.file.themeColors,
      themeFonts: state.file.themeFonts,
      styles: state.file.styles,
    })
    const before = snapshot()
    const applied = applyWorkbookTheme(runtime, lazyWorkbookRef, state, { colors, fonts })
    if (applied === 'no-theme') {
      throw new Error(
        "This workbook has no theme part (or no font scheme for fonts), so its theme can't change.",
      )
    }
    const after = snapshot()
    const restore = (to: typeof before) => () => {
      say(state.editJournal, null, 'theme')
      if (to.journal.colors) state.editJournal.theme.colors = to.journal.colors
      else delete state.editJournal.theme.colors
      if (to.journal.fonts) state.editJournal.theme.fonts = to.journal.fonts
      else delete state.editJournal.theme.fonts
      state.file.themeColors = to.themeColors
      state.file.themeFonts = to.themeFonts
      state.file.styles = to.styles
      if (lazyWorkbookRef.current !== state) return
      restyleForTheme(runtime, lazyWorkbookRef, state)
      setPendingEdits(journalSize(state.editJournal))
    }
    pushVisualUndo(runtime, { undo: restore(before), redo: restore(after) })
    setPendingEdits(journalSize(state.editJournal))
  } else if (op.op === 'set_tab_color') {
    // Univer's tab color command paints the tab; the journal's page-setup
    // state carries it to the save (<sheetPr><tabColor>), with an undo step.
    const target = sheetById(op.sheetId)
    const prior = state.editJournal.pageSetup.get(op.sheetId)?.tabColor
    target.setTabColor(op.color ?? '')
    const restore = (color: string | null | undefined) => () => {
      const current = state.editJournal.pageSetup.get(op.sheetId)
      if (color !== undefined) recordPageSetup(state.editJournal, op.sheetId, { tabColor: color })
      else if (current) {
        delete current.tabColor
        say(state.editJournal, op.sheetId, 'the color of its tab')
      }
      if (lazyWorkbookRef.current === state) setPendingEdits(journalSize(state.editJournal))
    }
    recordPageSetup(state.editJournal, op.sheetId, { tabColor: op.color })
    pushVisualUndo(runtime, { undo: restore(prior), redo: restore(op.color) })
    setPendingEdits(journalSize(state.editJournal))
  } else if (op.op === 'protect_workbook') {
    // Review › Protect Workbook (protection-actions.ts), plus the undo step
    // the ribbon's toggle does not take, so the run can revert it.
    const before = state.editJournal.workbookProtection.desired
    const result = setWorkbookStructureLock(state, op.protected)
    if (result === 'password') {
      throw new Error(
        'The workbook structure is protected with a password; it can only be changed in a program that knows the password.',
      )
    }
    if (result === 'unchanged') {
      notices.push(
        `protect_workbook: the structure is already ${op.protected ? 'protected' : 'unprotected'}`,
      )
      return
    }
    const after = state.editJournal.workbookProtection.desired
    const restore = (desired: boolean | null) => () => {
      state.editJournal.workbookProtection.desired = desired
      say(state.editJournal, null, "the sheets' structure, its protection")
      if (lazyWorkbookRef.current === state) setPendingEdits(journalSize(state.editJournal))
    }
    pushVisualUndo(runtime, { undo: restore(before), redo: restore(after) })
    setPendingEdits(journalSize(state.editJournal))
  } else if (op.op === 'set_allow_edit_ranges') {
    // Review › Allow Edit Ranges (protection-actions.ts), with an undo step.
    sheetById(op.sheetId)
    const ranges = state.sheetProtectedRanges.get(op.sheetId)
    const wasDirty = state.editJournal.protectedRangesDirty.has(op.sheetId)
    const refused = setAllowEditRanges(
      state,
      op.sheetId,
      op.ranges.map((entry) => ({ name: entry.name, sqref: entry.range })),
    )
    if (refused !== null) {
      throw new Error(
        refused === 'appRangesPasswordBlocked'
          ? 'This sheet has allow-edit ranges protected with a password; they cannot be rewritten.'
          : "This sheet's protection is still being indexed — retry after workbook indexing completes.",
      )
    }
    const next = state.sheetProtectedRanges.get(op.sheetId)
    const restore =
      (list: typeof ranges, dirty: boolean): (() => void) =>
      () => {
        if (list) state.sheetProtectedRanges.set(op.sheetId, list)
        else state.sheetProtectedRanges.delete(op.sheetId)
        say(state.editJournal, op.sheetId, 'the ranges open for editing')
        if (dirty) state.editJournal.protectedRangesDirty.add(op.sheetId)
        else state.editJournal.protectedRangesDirty.delete(op.sheetId)
        if (lazyWorkbookRef.current === state) setPendingEdits(journalSize(state.editJournal))
      }
    pushVisualUndo(runtime, { undo: restore(ranges, wasDirty), redo: restore(next, true) })
    setPendingEdits(journalSize(state.editJournal))
  } else if (op.op === 'group_rows' || op.op === 'group_cols') {
    // The ribbon's Data › Outline core (data-tools-actions.ts).
    const start = op.op === 'group_rows' ? op.row - 1 : columnIndex(op.column)
    const result = applyOutline(
      runtime,
      state,
      sheetById(op.sheetId),
      { start, end: start + op.count - 1 },
      OUTLINE_ACTIONS[op.action ?? 'group'],
      op.op === 'group_rows' ? 'rows' : 'cols',
      () => {
        if (lazyWorkbookRef.current === state) setPendingEdits(journalSize(state.editJournal))
      },
    )
    if (!result.changed) {
      throw new Error(
        result.message === 'appOutlineMaxLevel'
          ? `${op.op}: the span is already at the deepest outline level (8).`
          : `${op.op}: the span is not grouped, nothing to ungroup.`,
      )
    }
    setPendingEdits(journalSize(state.editJournal))
  } else if (op.op === 'subtotal') {
    // The Data › Subtotal dialog's core (data-tools-actions.ts).
    const result = insertSubtotals(runtime, sheetById(op.sheetId), parseRange(op.range), {
      groupCol: columnIndex(op.groupBy),
      valueCols: op.columns.map(columnIndex),
      agg: op.function,
    })
    if (!result.ok)
      throw new Error(result.error ?? SUBTOTAL_REFUSALS[result.message] ?? t(result.message))
    notices.push(
      `subtotal ${op.range}: ${result.groups} group total row(s) and a Grand Total row inserted`,
    )
  } else if (op.op === 'remove_duplicates') {
    // The ribbon's Remove Duplicates core (remove-duplicates.ts).
    const removed = removeDuplicateRows(
      sheetById(op.sheetId),
      parseRange(op.range),
      op.hasHeader ?? false,
      op.columns?.map(columnIndex),
    )
    notices.push(
      removed === 0
        ? `remove_duplicates ${op.range}: no duplicate rows, nothing changed`
        : `remove_duplicates ${op.range}: removed ${removed} duplicate row(s)`,
    )
    if (removed === 0) return
  } else if (op.op === 'set_note') {
    const target = sheetById(op.sheetId)
    const noteRange = target.getRange(op.address)
    // The note facade writes mutations without history: take one undo step (sheets-agent.md, Undo).
    const before = noteRange.getNote()
    const cell = parseAddress(op.address)
    const after =
      op.text === null
        ? null
        : {
            id: `note-${op.sheetId}-${cell.row}-${cell.column}`,
            row: cell.row,
            col: cell.column,
            width: 220,
            height: 90,
            note: op.text,
          }
    const showNote = (note: typeof before) => () => {
      if (note) noteRange.createOrUpdateNote(note)
      else if (noteRange.getNote()) noteRange.deleteNote()
    }
    showNote(after)()
    pushVisualUndo(runtime, { undo: showNote(before && { ...before }), redo: showNote(after) })
  } else {
    const edit = await buildAiChartEdit(ctx.visualContext(), state, workbook, op)
    run.assertCurrent()
    ctx.chartEditRef.current(op.chartPath, edit)
  }
  run.markApplied()
}

function headerFooterParts(
  parts: {
    left?: string | undefined
    center?: string | undefined
    right?: string | undefined
  } | null,
): HeaderFooterParts | null {
  if (parts === null) return null
  return {
    ...(parts.left === undefined ? {} : { left: parts.left }),
    ...(parts.center === undefined ? {} : { center: parts.center }),
    ...(parts.right === undefined ? {} : { right: parts.right }),
  }
}
