// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The ribbon dispatcher, second part: view, freeze, trace, structural, insert, export and layout commands (ribbon-actions.ts). */
import { BooleanNumber, type ICellData } from '@univerjs/core'
import { IRenderManagerService, SHEET_VIEWPORT_KEY } from '@univerjs/engine-render'
import { SheetSkeletonManagerService } from '@univerjs/preset-sheets-core'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { afterFullLoad } from '../after-full-load'
import { openFind } from '../find-loader'
import { beginUndoBatch } from '../undo-batch'
import {
  handleFormatAsTable,
  handleApplyFormula,
  handleCreateNamesFromSelection,
} from '../data-tools-actions'
import { CELL_STYLE_PRESETS } from '@gladoffice/xlsx-gateway/glad/cell-styles'
import { isSheetRemoved, recordPageSetup, journalSize } from '../edit-journal'
import { formulaViewSheets, applyShowFormulasView } from '../formula-view'
import { t, getLang, type StringKey } from '../i18n/locale'
import { formatNumber } from '../i18n/numbers'
import { requestCellsAction } from '../insert-delete-cells'
import { handleOpenSlicerPicker, handleOpenTimelinePicker } from '../pivot-actions'
import { whenPivotsAreRead } from '../sheet-pivots'
import { collectPrecedents, installTraceArrows, collectDependents } from '../trace-arrows'
import { applyFormatPatchToRange, characterWidthToPixels, getScrollAnchor } from '../univer-sync'
import { commitActiveCellEditor, hasOpenEntry, type ActiveCellEditor } from '../cell-entry'
import type { ActiveWorkbook, UniverRuntime } from '../univer-state'
import {
  handleInsertChart,
  handleInsertPivotChart,
  startShapeDraw,
  handleInsertShape,
  handleInsertPicture,
  handleInsertScreenshot,
} from '../visual-actions'
import { stepZoomPercent, clampZoomRatio, clampZoomPercent } from '../zoom-range'
import { ACTIVATE_ADJACENT_SHEET_ID } from '../excel-shortcuts'
import type { RibbonCommandContext } from '../ribbon-actions'
import { handleStyleCommand } from './style-commands'

/// Univer's built-in header sizes, restored when headings toggle back on.
const DEFAULT_ROW_HEADER_WIDTH = 46
const DEFAULT_COLUMN_HEADER_HEIGHT = 20

/**
 * Print or an export. A cell still being edited is entered first, as Save does
 * (docs/spec/editors/spreadsheet.md, An open cell edit).
 */
async function exportWithOpenEdit(
  ctx: RibbonCommandContext,
  runtime: UniverRuntime,
  [waiting, busy]: readonly [StringKey, StringKey],
  run: () => Promise<unknown>,
): Promise<unknown> {
  const editor = runtime.univerAPI.getActiveWorkbook() as ActiveCellEditor | null
  if (hasOpenEntry(editor, runtime)) {
    ctx.setMessage(t(busy))
    // an edit that cannot be entered stops it, as it stops Save As
    if (!(await commitActiveCellEditor(editor, runtime).catch(() => false))) {
      ctx.setMessage('')
      return
    }
  }
  return afterFullLoad(ctx, t(waiting), run)
}

/**
 * The dispatcher's second part: view, freeze, trace and structural commands, then the
 * prefixed insert, export and layout families (handleRibbonCommand).
 */
export function handleViewInsertCommand(
  ctx: RibbonCommandContext,
  command: string,
  runtime: UniverRuntime,
  worksheet: ReturnType<ActiveWorkbook['getActiveSheet']> | undefined,
): void {
  switch (command) {
    case 'zoom-in':
    case 'zoom-out':
    case 'zoom-reset': {
      if (!worksheet) return
      const percent =
        command === 'zoom-reset'
          ? 100
          : stepZoomPercent(Math.round(worksheet.getZoom() * 100), command === 'zoom-in' ? 1 : -1)
      worksheet.zoom(percent / 100)
      ctx.setMessage(t('appZoom', { percent }))
      return
    }
    case 'zoom-to-selection': {
      const workbook = runtime.univerAPI.getActiveWorkbook()
      const selection = workbook?.getActiveRange()?.getRange()
      if (!workbook || !worksheet || !selection) {
        ctx.setMessage(t('appSelectCellFirst'))
        return
      }
      const render = runtime.univer
        .__getInjector()
        .get(IRenderManagerService)
        .getRenderById(workbook.getId())
      const skeleton = render?.with(SheetSkeletonManagerService).getCurrentSkeleton()
      if (!render || !skeleton) return
      const rows = skeleton.rowHeightAccumulation
      const columns = skeleton.columnWidthAccumulation
      // Accumulation arrays are unscaled; entry i is the bottom/right edge of
      // line i, so the selection's extent is end-edge minus start-1-edge.
      const top = selection.startRow > 0 ? (rows[selection.startRow - 1] ?? 0) : 0
      const bottom = rows[Math.min(selection.endRow, rows.length - 1)] ?? 0
      const left = selection.startColumn > 0 ? (columns[selection.startColumn - 1] ?? 0) : 0
      const right = columns[Math.min(selection.endColumn, columns.length - 1)] ?? 0
      const viewWidth = render.engine.width - skeleton.rowHeaderWidthAndMarginLeft
      const viewHeight = render.engine.height - skeleton.columnHeaderHeightAndMarginTop
      if (right <= left || bottom <= top || viewWidth <= 0 || viewHeight <= 0) return
      const ratio = clampZoomRatio(
        Math.min(viewWidth / (right - left), viewHeight / (bottom - top)),
      )
      // Scroll only after the zoom lands: the scroll target clamps against
      // the viewport extents, and at the old ratio a selection near the grid
      // edge clamps short and ends up off-screen.
      void runtime.univerAPI
        .executeCommand('sheet.command.set-zoom-ratio', {
          unitId: workbook.getId(),
          subUnitId: worksheet.getSheetId(),
          zoomRatio: Number(ratio.toFixed(2)),
        })
        .then(() =>
          runtime.univerAPI.executeCommand('sheet.command.scroll-to-cell', {
            range: selection,
            forceTop: true,
            forceLeft: true,
          }),
        )
      ctx.setMessage(t('appZoom', { percent: Math.round(ratio * 100) }))
      return
    }
    case 'toggle-headings': {
      const workbook = runtime.univerAPI.getActiveWorkbook()
      if (!workbook || !worksheet) return
      const sheetId = worksheet.getSheetId()
      const config = worksheet.getSheet().getConfig()
      const nextHidden = config.rowHeader.hidden !== BooleanNumber.TRUE
      // The skeleton reads these on every rebuild (sheet switches, reloads);
      // the two size commands below repaint the current view.
      config.rowHeader.hidden = nextHidden ? BooleanNumber.TRUE : BooleanNumber.FALSE
      config.columnHeader.hidden = nextHidden ? BooleanNumber.TRUE : BooleanNumber.FALSE
      const unitId = workbook.getId()
      // Univer's set-row-header-width infers the horizontal shift from the
      // corner viewport's width with a `|| 46` fallback; after hiding, that
      // reads 46 either way (stale value, or the fallback swallowing 0), so
      // re-showing computes a zero shift and leaves the grid under the
      // row-header strip. Record the expected viewport lefts and correct
      // after the commands — a no-op whenever Univer shifts correctly.
      const render = runtime.univer.__getInjector().get(IRenderManagerService).getRenderById(unitId)
      const scene = render?.scene
      const skeleton = render?.with(SheetSkeletonManagerService).getCurrentSkeleton()
      const viewMain = scene?.getViewport(SHEET_VIEWPORT_KEY.VIEW_MAIN)
      const viewColumnRight = scene?.getViewport(SHEET_VIEWPORT_KEY.VIEW_COLUMN_RIGHT)
      const nextWidth = nextHidden ? 0 : DEFAULT_ROW_HEADER_WIDTH
      const shift = skeleton ? nextWidth - skeleton.rowHeaderWidth : 0
      const mainLeft = (viewMain?.left ?? 0) + shift
      const columnRightLeft = (viewColumnRight?.left ?? 0) + shift
      void Promise.all([
        runtime.univerAPI.executeCommand('sheet.command.set-row-header-width', {
          unitId,
          subUnitId: sheetId,
          size: nextWidth,
        }),
        runtime.univerAPI.executeCommand('sheet.command.set-col-header-height', {
          unitId,
          subUnitId: sheetId,
          size: nextHidden ? 0 : DEFAULT_COLUMN_HEADER_HEIGHT,
        }),
      ]).then(() => {
        if (!viewMain || viewMain.left === mainLeft) return
        viewMain.left = mainLeft
        viewColumnRight?.setViewportSize({ left: columnRightLeft })
        scene?.makeDirty(true)
      })
      const state = ctx.lazyWorkbookRef.current
      if (state && !isSheetRemoved(state.editJournal, sheetId)) {
        recordPageSetup(state.editJournal, sheetId, { showHeadings: !nextHidden })
        ctx.setPendingEdits(journalSize(state.editJournal), `${sheetId} headings`)
      }
      ctx.setMessage(t(nextHidden ? 'appHeadingsHidden' : 'appHeadingsShown'))
      return
    }
    case 'freeze-top-row':
      if (!worksheet) return
      if (ctx.lazyWorkbookRef.current) {
        void ctx.runOps(
          [{ op: 'set_freeze', sheetId: worksheet.getSheetId(), rows: 1, columns: 0 }],
          t('appTopRowFrozen'),
        )
        return
      }
      // Freeze/gridline changes journal from their mutations (App listener),
      // so Univer's undo/redo keeps the journal in step.
      worksheet.setFreeze({ startRow: 1, startColumn: -1, xSplit: 0, ySplit: 1 })
      ctx.setMessage(t('appTopRowFrozen'))
      return
    case 'freeze-first-col':
      if (!worksheet) return
      if (ctx.lazyWorkbookRef.current) {
        void ctx.runOps(
          [{ op: 'set_freeze', sheetId: worksheet.getSheetId(), rows: 0, columns: 1 }],
          t('appFirstColFrozen'),
        )
        return
      }
      worksheet.setFreeze({ startRow: -1, startColumn: 1, xSplit: 1, ySplit: 0 })
      ctx.setMessage(t('appFirstColFrozen'))
      return
    case 'replace':
      // Replacing over a partially streamed workbook would silently skip
      // unloaded regions; fully-loaded ones are safe.
      if (ctx.lazyWorkbookRef.current && !ctx.lazyWorkbookRef.current.flags.preloadComplete) {
        ctx.setMessage(t('appReplaceNeedsFullLoad'))
        return
      }
      openFind(runtime, 'replace', ctx.setMessage)
      return
    case 'toggle-gridlines': {
      if (!worksheet) return
      const nextHidden = !worksheet.hasHiddenGridLines()
      worksheet.setHiddenGridlines(nextHidden)
      // The display toggle persists as sheetView@showGridLines on save.
      // The message also forces the render that refreshes the ribbon
      // checkbox (journalSize may not change here).
      const state = ctx.lazyWorkbookRef.current
      const sheetId = worksheet.getSheetId()
      if (state && !isSheetRemoved(state.editJournal, sheetId)) {
        ctx.setMessage(nextHidden ? t('appGridlinesHiddenSave') : t('appGridlinesShownSave'))
      } else {
        ctx.setMessage(nextHidden ? t('appGridlinesHidden') : t('appGridlinesShown'))
      }
      return
    }
    case 'toggle-show-formulas': {
      // Formula view is per-sheet state (sheetView/@showFormulas): remember it
      // for sheet switches and persist it on save.
      const sheetId = worksheet?.getSheetId()
      if (!sheetId) return
      const state = ctx.lazyWorkbookRef.current
      const sheets = formulaViewSheets(state)
      const next = !sheets.has(sheetId)
      if (next) sheets.add(sheetId)
      else sheets.delete(sheetId)
      applyShowFormulasView(runtime, state, sheetId)
      if (state && !isSheetRemoved(state.editJournal, sheetId)) {
        recordPageSetup(state.editJournal, sheetId, { showFormulas: next })
        ctx.setPendingEdits(journalSize(state.editJournal), `${sheetId} formulas shown`)
      }
      ctx.setMessage(next ? t('appShowingFormulas') : t('appShowingValues'))
      return
    }
    case 'trace-precedents':
    case 'trace-dependents': {
      const workbook = runtime.univerAPI.getActiveWorkbook()
      const active = workbook?.getActiveRange()
      if (!workbook || !worksheet || !active) {
        ctx.setMessage(t('appSelectCellFirst'))
        return
      }
      const row = active.getRow()
      const column = active.getColumn()
      const idPrefix = `trace-${ctx.traceArrowsRef.current.nextId}`
      ctx.traceArrowsRef.current.nextId += 1
      if (command === 'trace-precedents') {
        const formula = worksheet.getRange(row, column).getFormula()
        if (!formula) {
          ctx.setMessage(t('appTraceNoFormula'))
          return
        }
        const result = collectPrecedents(formula, worksheet.getSheetName(), {
          lastRow: worksheet.getLastRow(),
          lastColumn: worksheet.getLastColumn(),
          maxRows: worksheet.getMaxRows(),
          maxColumns: worksheet.getMaxColumns(),
        })
        if (result.areas.length === 0 && result.offSheet === 0) {
          ctx.setMessage(t('appTraceNoRefs'))
          return
        }
        ctx.traceArrowsRef.current.disposables.push(
          ...installTraceArrows(
            runtime,
            worksheet,
            result.areas.map((area) => ({
              from: { row: area.startRow, column: area.startColumn },
              to: { row, column },
            })),
            result.areas,
            idPrefix,
          ),
        )
        ctx.setMessage(
          t('appTracedPrecedents', { count: result.areas.length }) +
            (result.offSheet > 0
              ? ` ${t('appTraceOffSheetRefs', { count: result.offSheet })}`
              : ''),
        )
        return
      }
      const result = collectDependents(workbook.getSnapshot(), worksheet.getSheetName(), {
        row,
        column,
      })
      const loadedNote =
        ctx.lazyWorkbookRef.current && !ctx.lazyWorkbookRef.current.flags.preloadComplete
          ? t('appLoadedRegionOnly')
          : ''
      if (result.cells.length === 0 && result.offSheet === 0) {
        ctx.setMessage(t('appTraceNoDependents', { note: loadedNote }))
        return
      }
      ctx.traceArrowsRef.current.disposables.push(
        ...installTraceArrows(
          runtime,
          worksheet,
          result.cells.map((cell) => ({ from: { row, column }, to: cell })),
          [],
          idPrefix,
        ),
      )
      ctx.setMessage(
        t('appTracedDependents', { count: result.cells.length, note: loadedNote }) +
          (result.offSheet > 0 ? ` ${t('appTraceOffSheetDeps', { count: result.offSheet })}` : ''),
      )
      return
    }
    case 'remove-arrows': {
      const traced = ctx.traceArrowsRef.current.disposables
      ctx.traceArrowsRef.current.disposables = []
      for (const disposable of traced) {
        try {
          disposable.dispose()
        } catch {
          // The float layer already died with a closed workbook.
        }
      }
      ctx.setMessage(traced.length > 0 ? t('appTraceArrowsRemoved') : t('appNoTraceArrows'))
      return
    }
    case 'workbook-statistics': {
      const workbook = runtime.univerAPI.getActiveWorkbook()
      if (!workbook) return
      const snapshot = workbook.getSnapshot()
      let cells = 0
      let formulas = 0
      for (const sheet of Object.values(snapshot.sheets)) {
        for (const row of Object.values(sheet.cellData ?? {})) {
          for (const cell of Object.values(row ?? {}) as (ICellData | null | undefined)[]) {
            if (!cell) continue
            if (cell.v !== undefined && cell.v !== null && cell.v !== '') cells += 1
            if (typeof cell.f === 'string' && cell.f.length > 0) formulas += 1
          }
        }
      }
      const sheetCount = Object.keys(snapshot.sheets).length
      const loadedNote =
        ctx.lazyWorkbookRef.current && !ctx.lazyWorkbookRef.current.flags.preloadComplete
          ? t('appLoadedRegionOnly')
          : ''
      ctx.setMessage(
        t('appWorkbookStats', {
          sheets: sheetCount,
          cells: formatNumber(cells, getLang()),
          formulas: formatNumber(formulas, getLang()),
          note: loadedNote,
        }),
      )
      return
    }
    case 'freeze-here': {
      const active = runtime.univerAPI.getActiveWorkbook()?.getActiveRange()
      if (worksheet && active && ctx.lazyWorkbookRef.current) {
        void ctx.runOps(
          [
            {
              op: 'set_freeze',
              sheetId: worksheet.getSheetId(),
              rows: active.getRow(),
              columns: active.getColumn(),
            },
          ],
          t('appFrozenAtSelection'),
        )
        return
      }
      if (worksheet && active) {
        const rows = active.getRow()
        const columns = active.getColumn()
        worksheet.setFreeze({
          startRow: rows > 0 ? rows : -1,
          startColumn: columns > 0 ? columns : -1,
          xSplit: columns,
          ySplit: rows,
        })
        ctx.setMessage(t('appFrozenAtSelection'))
      }
      return
    }
    case 'unfreeze':
      if (!worksheet) return
      if (ctx.lazyWorkbookRef.current) {
        void ctx.runOps(
          [{ op: 'set_freeze', sheetId: worksheet.getSheetId(), rows: 0, columns: 0 }],
          null,
        )
        return
      }
      worksheet.cancelFreeze()
      return
    case 'insert-cells':
    case 'delete-cells': {
      if (!worksheet) {
        ctx.setMessage(t('appSelectCellFirst'))
        return
      }
      requestCellsAction(runtime, command === 'insert-cells' ? 'insert' : 'delete', (cellsMode) =>
        ctx.openDialog({ kind: 'cells', mode: cellsMode }),
      )
      return
    }
    case 'insert-row-here':
    case 'delete-row-here':
    case 'insert-col-here':
    case 'delete-col-here': {
      const active = runtime.univerAPI.getActiveWorkbook()?.getActiveRange()
      if (!worksheet || !active) {
        ctx.setMessage(t('appSelectCellFirst'))
        return
      }
      if (ctx.lazyWorkbookRef.current) {
        const sheetId = worksheet.getSheetId()
        const row = active.getRow() + 1
        const column = columnLabel(active.getColumn())
        const op: WorkbookOperation =
          command === 'insert-row-here'
            ? { op: 'insert_rows', sheetId, row, count: 1 }
            : command === 'delete-row-here'
              ? { op: 'delete_rows', sheetId, row, count: 1 }
              : command === 'insert-col-here'
                ? { op: 'insert_cols', sheetId, column, count: 1 }
                : { op: 'delete_cols', sheetId, column, count: 1 }
        void ctx.runOps([op], null)
        return
      }
      try {
        // BeforeCommandExecute gating decides whether the workbook allows it.
        if (command === 'insert-row-here') worksheet.insertRowsBefore(active.getRow(), 1)
        else if (command === 'delete-row-here') worksheet.deleteRows(active.getRow(), 1)
        else if (command === 'insert-col-here') worksheet.insertColumnsBefore(active.getColumn(), 1)
        else worksheet.deleteColumns(active.getColumn(), 1)
      } catch {
        // A canceled structural command already surfaced its own message.
      }
      return
    }
    default:
      break
  }
  if (command.startsWith('format-as-table:')) {
    handleFormatAsTable(ctx.dataToolsContext(), command.slice('format-as-table:'.length))
    return
  }
  if (command.startsWith('use-in-formula:')) {
    // Unlike Excel, this commits immediately instead of opening the editor,
    // so a non-empty cell (say, the header a Create-from-Selection left
    // selected) would silently lose its formula or value — refuse instead.
    const workbook = runtime.univerAPI.getActiveWorkbook()
    const active = workbook?.getActiveRange()
    if (!workbook || !worksheet || !active) {
      ctx.setMessage(t('appSelectCellFirst'))
      return
    }
    const cell = worksheet.getRange(active.getRow(), active.getColumn(), 1, 1)
    const value = cell.getValue()
    if (cell.getFormula() || (value != null && value !== '')) {
      ctx.setMessage(t('appUseInFormulaNeedsEmptyCell'))
      return
    }
    // Defined names contain no colons, so the remainder is the whole name.
    const error = handleApplyFormula(
      ctx.dataToolsContext(),
      `=${command.slice('use-in-formula:'.length)}`,
    )
    if (error) ctx.setMessage(error)
    return
  }
  if (command === 'create-names:top' || command === 'create-names:left') {
    handleCreateNamesFromSelection(
      ctx.dataToolsContext(),
      command === 'create-names:top' ? 'top' : 'left',
    )
    return
  }
  if (command.startsWith('cell-style:')) {
    const presets = CELL_STYLE_PRESETS[command.slice('cell-style:'.length)]
    const range = runtime.univerAPI.getActiveWorkbook()?.getActiveRange()
    if (!presets || !range) {
      ctx.setMessage(t('appSelectCellsFirst'))
      return
    }
    const undoBatch = beginUndoBatch(runtime, { userAction: true })
    try {
      for (const patch of presets) applyFormatPatchToRange(range, patch)
    } finally {
      undoBatch.settle()
    }
    ctx.setMessage(t('appCellStyleApplied'))
    return
  }
  if (command.startsWith('insert-chart:')) {
    void handleInsertChart(ctx.visualContext(), command.slice('insert-chart:'.length))
    return
  }
  if (command.startsWith('insert-pivot-chart:')) {
    const type = command.slice('insert-pivot-chart:'.length)
    void whenPivotsAreRead(ctx.lazyWorkbookRef, () =>
      handleInsertPivotChart(ctx.visualContext(), type),
    )
    return
  }
  if (command === 'slicer-open') {
    void whenPivotsAreRead(ctx.lazyWorkbookRef, () => handleOpenSlicerPicker(ctx.pivotContext()))
    return
  }
  if (command === 'timeline-open') {
    void whenPivotsAreRead(ctx.lazyWorkbookRef, () => handleOpenTimelinePicker(ctx.pivotContext()))
    return
  }
  if (command.startsWith('insert-shape:')) {
    // Excel parity: gallery pick arms the crosshair draw mode (click = default
    // size, drag = custom, Shift = square, Esc = cancel)
    startShapeDraw(ctx.visualContext(), command.slice('insert-shape:'.length))
    return
  }
  if (command === 'insert-textbox') {
    handleInsertShape(ctx.visualContext(), 'rect', true)
    return
  }
  if (command === 'insert-picture') {
    handleInsertPicture(ctx.visualContext())
    return
  }
  if (command === 'format-as-table') {
    handleFormatAsTable(ctx.dataToolsContext(), 'TableStyleMedium2')
    return
  }
  if (command.startsWith('page-layout:')) {
    ctx.handlePageLayoutCommand(command.slice('page-layout:'.length))
    return
  }
  // an export asked for during the full load follows it (after-full-load.ts)
  const exports: Record<string, [StringKey, StringKey, () => Promise<unknown>]> = {
    'export-pdf': ['appPdfNeedsFullLoad', 'appPdfRendering', () => ctx.handleExportPdf()],
    print: ['appPrintNeedsFullLoad', 'appPrintPreparing', () => ctx.handlePrint()],
    'export-csv': ['appCsvExportNeedsFullLoad', 'appCsvExporting', () => ctx.handleExportCsv()],
    'export-tsv': [
      'appTsvExportNeedsFullLoad',
      'appTsvExporting',
      () => ctx.handleExportCsv('tsv'),
    ],
    'export-html': ['appHtmlExportNeedsFullLoad', 'appHtmlExporting', () => ctx.handleExportHtml()],
  }
  const exported = exports[command]
  if (exported) {
    const [waiting, busy, run] = exported
    void exportWithOpenEdit(ctx, runtime, [waiting, busy], run)
    return
  }
  if (command === 'insert-screenshot') {
    void handleInsertScreenshot(ctx.visualContext())
    return
  }
  if (command.startsWith('row-height:') || command.startsWith('col-width:')) {
    const active = runtime.univerAPI.getActiveWorkbook()?.getActiveRange()
    if (!worksheet || !active) {
      ctx.setMessage(t('appSelectCellFirst'))
      return
    }
    const isRow = command.startsWith('row-height:')
    const value = Number(command.slice(command.indexOf(':') + 1))
    // file units: points for rows (max 409.5), character width for columns (max 255)
    if (!Number.isFinite(value) || value < 0 || value > (isRow ? 409.5 : 255)) return
    const area = active.getRange()
    const [start, end] = isRow ? [area.startRow, area.endRow] : [area.startColumn, area.endColumn]
    const count = end - start + 1
    const pixels = Math.round(isRow ? (value * 96) / 72 : characterWidthToPixels(value))
    if (pixels > 0) {
      if (isRow) worksheet.setRowHeightsForced(start, count, pixels)
      else worksheet.setColumnWidths(start, count, pixels)
      return
    }
    // a line without a size is a hidden one, as in Excel
    if (isRow) worksheet.hideRows(start, count)
    else worksheet.hideColumns(start, count)
    // Univer selects the line beside the hidden ones; the next command is for the same cells
    runtime.univerAPI.getActiveWorkbook()?.setActiveRange(active)
    return
  }
  if (command.startsWith('zoom:')) {
    const raw = Number(command.slice('zoom:'.length))
    if (worksheet && Number.isFinite(raw)) {
      const percent = clampZoomPercent(raw)
      worksheet.zoom(percent / 100)
      ctx.setMessage(t('appZoom', { percent }))
    }
    return
  }
  // the next or previous sheet (Alt+PgDn / Alt+PgUp in a browser, global-shortcuts.ts)
  if (command.startsWith('sheet-step:')) {
    void runtime.univerAPI.executeCommand(ACTIVATE_ADJACENT_SHEET_ID, {
      step: command.endsWith(':-1') ? -1 : 1,
    })
    return
  }
  // Excel's PageUp/PageDown (Alt+ = one screen left/right): move the active
  // cell by one viewport of rows/columns and scroll the view with it, keeping
  // the cell's on-screen position.
  if (command.startsWith('page-row:') || command.startsWith('page-col:')) {
    const horizontal = command.startsWith('page-col:')
    const direction = command.endsWith(':-1') ? -1 : 1
    const workbook = runtime.univerAPI.getActiveWorkbook()
    const sheet = workbook?.getActiveSheet()
    const active = workbook?.getActiveRange()
    if (!workbook || !sheet || !active) return
    // typing in a cell: PageUp/Down belongs to the editor, not navigation
    const editing = workbook as unknown as { isCellEditing?(): boolean }
    if (editing.isCellEditing?.()) return
    let visible: {
      startRow: number
      endRow: number
      startColumn: number
      endColumn: number
    } | null = null
    try {
      visible = sheet.getVisibleRange()
    } catch {
      /* no scroll render controller yet (still booting) */
    }
    if (!visible) return
    const page = horizontal
      ? Math.max(1, visible.endColumn - visible.startColumn)
      : Math.max(1, visible.endRow - visible.startRow)
    const maxRow = sheet.getMaxRows() - 1
    const maxColumn = sheet.getMaxColumns() - 1
    const clamp = (value: number, max: number): number => Math.min(max, Math.max(0, value))
    const row = horizontal ? active.getRow() : clamp(active.getRow() + direction * page, maxRow)
    const column = horizontal
      ? clamp(active.getColumn() + direction * page, maxColumn)
      : active.getColumn()
    // Anchor from the scroll state, not visible.start*: on RTL sheets
    // getVisibleRange().startColumn is not what scrollToCell anchors, and a
    // vertical page must keep the horizontal scroll bit-exact (and vice
    // versa). Paging keeps logical direction, like the arrow keys.
    const rtl = sheet.getSheet().getConfig().rightToLeft === BooleanNumber.TRUE
    const anchor = getScrollAnchor(workbook, sheet) ?? {
      row: visible.startRow,
      column: rtl ? visible.endColumn : visible.startColumn,
    }
    // The RTL scroll state records home as a flush-right sentinel (column 0).
    // scrollToCell round-trips it absolutely (vertical pages keep it so the
    // horizontal position stays capped at exactly flush), but horizontal page
    // arithmetic needs the true visually-left column.
    const anchorColumn =
      rtl && horizontal ? Math.max(anchor.column, visible.endColumn) : anchor.column
    const viewRow = horizontal ? anchor.row : clamp(anchor.row + direction * page, maxRow)
    const viewColumn = horizontal
      ? clamp(anchorColumn + direction * page, maxColumn)
      : anchor.column
    workbook.setActiveRange(sheet.getRange(row, column))
    sheet.scrollToCell(viewRow, viewColumn)
    return
  }
  handleStyleCommand(ctx, command, runtime, worksheet)
}
