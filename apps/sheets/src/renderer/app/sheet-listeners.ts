// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import {
  cellValueBounds,
  loadVisibleRange,
  matrixBounds,
  journalRangeSnapshot,
  queueSparklineInstall,
  RECALC_MAX_FAILURES,
  queueFormulaRecalc,
  workbookStructureLocked,
  VISUAL_UNDO_COMMAND_ID,
} from '../univer-sync'
import {
  journalSuppression,
  holdsVisuals,
  inheritDuplicateFileState,
  lazySheetMeta,
  type UniverRuntime,
  type LazyWorkbookState,
  pivotSourceSheetName,
} from '../univer-state'
import { filterAreaFor, holdTableFilter, tableOverlapping } from '../plan-operations/gates'
import { recordRangeMove } from '../range-move'
import { changesPivotCells, pivotAreas } from '../sheet-pivots'
import { renameChartRefsForSheet } from '../workbook-ops'
import type { SheetsChrome } from '../../chrome/store.svelte'
import {
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  IUndoRedoService,
  LocaleService,
  type IRange,
} from '@univerjs/core'
import { showToast } from '@gladoffice/ui/toast-bus'
import { fitsFormula } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { holdToExcelLimits } from '../excel-limits'
import { collectCellFormulaTexts, quadraticFormulaError } from '../formula-cost'
import type { CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { iconSetSaveable, cfRuleUnsaveableReason } from '@gladoffice/xlsx-gateway/gateway/xlsx-cf'
import {
  type CellRange,
  recordSheetDuplicate,
  recordSheetInsert,
  recordSheetRemove,
  recordSheetOrderChange,
  recordSheetHidden,
  recordSheetRename,
  journalSize,
  recordDefinedNamesChange,
  recordNoteChange,
  recordStructuralOp,
  movedWith,
  moveLinks,
  recordFilterChange,
  recordCfChange,
  recordDvChange,
  isSheetRemoved,
  recordPageSetup,
  shiftVisualForStructuralOp,
  recordSetNumfmt,
  recordRemoveNumfmt,
  recordSetRangeValues,
} from '../edit-journal'
import {
  COPY_SHEET_COMMAND,
  ROW_COLUMN_MUTATIONS,
  MERGE_MUTATIONS,
  AXIS_ATTR_MUTATIONS,
  SET_RANGE_VALUES_MUTATION,
  SET_NUMFMT_MUTATION,
  REMOVE_NUMFMT_MUTATION,
  SHEET_LIFECYCLE_MUTATIONS,
  REORDER_RANGE_MUTATION,
  FILTER_MUTATIONS,
  CF_MUTATIONS,
  DV_MUTATIONS,
  DEFINED_NAME_MUTATIONS,
  NOTE_MUTATIONS,
  MOVE_RANGE_MUTATION,
  MOVE_ROWS_MUTATION,
  SET_FROZEN_MUTATION,
  TOGGLE_GRIDLINES_MUTATION,
  SET_ZOOM_OPERATION,
  SET_ZOOM_COMMAND,
  pixelsToCharacterWidth,
  SET_RANGE_VALUES_COMMAND,
  SET_TABLE_FILTER_COMMAND,
  STRUCTURAL_EDIT_COMMAND_PATTERN,
  CF_RULE_COMMAND_PATTERN,
  SORT_COMMAND_PATTERN,
  FILTER_AREA_COMMAND_PATTERN,
  FILTER_COMMAND_PATTERN,
  REFILTER_COMMAND_PATTERN,
  OPEN_FILTER_PANEL_OPERATION,
  MOVE_RANGE_COMMAND,
  MOVE_ROWS_COMMAND,
  RANGE_SHIFT_COMMAND_PATTERN,
  FULL_LOAD_MAX_CELLS,
  AUTO_FILL_COMMAND,
  CF_EDIT_COMMAND_PATTERN,
  DV_EDIT_COMMAND_PATTERN,
  STRUCTURE_LOCK_COMMANDS,
  BLOCKED_COMMAND_PATTERN,
} from '../app-constants'
import { cellMoveOf, recordCellMove } from '../cell-moves'
import { laysTableOnTable, onlyFollows } from '../line-moves'
import { sharedFormulaResolverFor } from '../shared-formula-journal'
import { mapFilterRange, mapProtectedRanges } from '../moved-file-state'
import { shiftPinnedCells } from '../formula-closure'
import { t } from '../i18n/locale'
import { watchKeptState } from '../undo-batch'
import { netAxisDelta } from '../view-transform'

// Source sheet id of an in-flight copy-sheet command; the next insert-sheet
// mutation is that copy and must journal as a duplicate, not a blank add.
let pendingCopySource: string | undefined
// Ends the reading of the command that runs: the grid's own menu runs those that change what a
// filter hides in no batch.
let endCommandStep: (() => void) | undefined

interface JournalListenerDeps {
  readonly runtime: UniverRuntime
  readonly editingCellRef: RefObject<boolean>
  readonly setNeedsSave: Dispatch<SetStateAction<boolean>>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly queueChartDataSync: (sheetId: string, bounds: CellBounds) => void
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly setPendingEdits: (count: number) => void
  readonly pageBreakLayersRef: RefObject<Map<string, { dispose(): void }[]>>
  readonly installPageBreakLayers: (sheetId: string) => void
  readonly refreshLazyVisuals: (state: LazyWorkbookState) => void
  readonly sparklineDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly sparklineTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
}

export function installJournalListener(deps: JournalListenerDeps) {
  const {
    runtime,
    editingCellRef,
    setNeedsSave,
    lazyWorkbookRef,
    queueChartDataSync,
    setMessage,
    setPendingEdits,
    pageBreakLayersRef,
    installPageBreakLayers,
    refreshLazyVisuals,
    sparklineDisposablesRef,
    sparklineTimerRef,
  } = deps
  /** the step an Undo or Redo is in, or else the newest one, still on top of the history */
  const topStep = () => runtime.univer.__getInjector().get(IUndoRedoService).pitchTopUndoElement()
  const isUndo = (params: unknown) =>
    topStep()?.undoMutations.some((mutation) => mutation.params === params) ?? false
  /** the Undo that brings deleted rows or columns back; its next cell write fills them */
  let restoring: { step: unknown; filled: boolean } | undefined
  const restore = () => (restoring?.step === topStep() ? restoring : undefined)
  return runtime.univerAPI.addEvent(runtime.univerAPI.Event.CommandExecuted, (event) => {
    if (event.id === SET_RANGE_VALUES_MUTATION) holdTableFilter(runtime, lazyWorkbookRef, event)
    if (journalSuppression.active) return
    // The formula engine re-applies cached results with these execution
    // options; they are derived state, never user edits.
    const options = event.options as { fromFormula?: boolean } | undefined
    if (options?.fromFormula) return
    if (event.id === 'doc.mutation.rich-text-editing' && editingCellRef.current) {
      const params = event.params as { unitId?: string; isSync?: boolean } | undefined
      if (
        !params?.isSync &&
        (params?.unitId === DOCS_NORMAL_EDITOR_UNIT_ID_KEY ||
          params?.unitId === DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY)
      ) {
        setNeedsSave(true)
        window.desktopApi?.notifyPendingEdits?.(1)
      }
      return
    }
    // The copy finished (or failed); a stale source must not claim a
    // later, unrelated insert-sheet.
    if (event.id === COPY_SHEET_COMMAND) {
      pendingCopySource = undefined
      return
    }
    if (endCommandStep && REFILTER_COMMAND_PATTERN.test(event.id)) {
      endCommandStep()
      endCommandStep = undefined
      return
    }
    // an Undo or Redo put state back that no mutation carries
    if (event.id === VISUAL_UNDO_COMMAND_ID && lazyWorkbookRef.current) {
      setPendingEdits(journalSize(lazyWorkbookRef.current.editJournal))
      for (const sheetId of [...pageBreakLayersRef.current.keys()]) installPageBreakLayers(sheetId)
      return
    }
    const rowColumn = ROW_COLUMN_MUTATIONS[event.id]
    const merge = MERGE_MUTATIONS[event.id]
    const axisAttr = AXIS_ATTR_MUTATIONS[event.id]
    if (
      event.id !== SET_RANGE_VALUES_MUTATION &&
      event.id !== SET_NUMFMT_MUTATION &&
      event.id !== REMOVE_NUMFMT_MUTATION &&
      !rowColumn &&
      !merge &&
      !axisAttr &&
      !SHEET_LIFECYCLE_MUTATIONS.has(event.id) &&
      event.id !== REORDER_RANGE_MUTATION &&
      !FILTER_MUTATIONS.has(event.id) &&
      !CF_MUTATIONS.has(event.id) &&
      !DV_MUTATIONS.has(event.id) &&
      !DEFINED_NAME_MUTATIONS.has(event.id) &&
      !NOTE_MUTATIONS.has(event.id) &&
      event.id !== MOVE_RANGE_MUTATION &&
      event.id !== MOVE_ROWS_MUTATION &&
      event.id !== SET_FROZEN_MUTATION &&
      event.id !== TOGGLE_GRIDLINES_MUTATION &&
      event.id !== SET_ZOOM_OPERATION &&
      event.id !== SET_ZOOM_COMMAND
    ) {
      return
    }
    const state = lazyWorkbookRef.current
    if (!state) {
      // Demo mode journals nothing, but chart↔data sync still applies.
      if (event.id === SET_RANGE_VALUES_MUTATION) {
        const demoParams = event.params as { subUnitId?: string; cellValue?: unknown } | undefined
        const bounds = cellValueBounds(demoParams?.cellValue)
        if (demoParams?.subUnitId && bounds) queueChartDataSync(demoParams.subUnitId, bounds)
      }
      return
    }
    const params = event.params as
      | {
          unitId?: string
          subUnitId?: string
          cellValue?: unknown
          range?: IRange
          ranges?: IRange[]
          order?: Record<number, number>
          name?: string
          sheet?: { id?: string; name?: string }
        }
      | undefined
    if (params?.unitId !== `file-${state.file.sha256}`) return
    const undone = isUndo(params) ? topStep()!.redoMutations.map((one) => one.params) : []
    state.editJournal.step = { params, undone }
    if (SHEET_LIFECYCLE_MUTATIONS.has(event.id)) {
      if (event.id === 'sheet.mutation.insert-sheet') {
        const { id, name } = params.sheet ?? {}
        if (typeof id === 'string' && typeof name === 'string') {
          if (pendingCopySource !== undefined) {
            recordSheetDuplicate(state.editJournal, id, name, pendingCopySource)
            inheritDuplicateFileState(state, id, pendingCopySource)
            if (holdsVisuals(state, pendingCopySource)) setMessage(t('appDuplicateVisuals'))
            if (
              lazySheetMeta(state, pendingCopySource) &&
              !(state.formulaMode && state.flags.preloadComplete)
            ) {
              state.streamAliases.set(id, pendingCopySource)
              const resident = state.loadedRanges.get(pendingCopySource)
              if (resident) state.loadedRanges.set(id, resident)
              // The copy becomes active before this handler ran; its
              // first viewport load found no meta and bailed.
              setTimeout(() => {
                if (lazyWorkbookRef.current !== state) return
                const copy = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(id)
                if (copy) void loadVisibleRange(runtime, lazyWorkbookRef, copy, setMessage)
              }, 0)
            }
            pendingCopySource = undefined
          } else {
            recordSheetInsert(state.editJournal, id, name)
          }
        }
      } else if (event.id === 'sheet.mutation.remove-sheet') {
        if (typeof params.subUnitId === 'string') {
          recordSheetRemove(state.editJournal, params.subUnitId)
        }
      } else if (event.id === 'sheet.mutation.set-worksheet-order') {
        recordSheetOrderChange(state.editJournal)
      } else if (event.id === 'sheet.mutation.set-worksheet-hidden') {
        const hidden = (params as { hidden?: number | boolean }).hidden
        if (typeof params.subUnitId === 'string' && hidden !== undefined) {
          const originallyHidden =
            state.file.sheets.find((sheet) => sheet.id === params.subUnitId)?.hidden ?? false
          recordSheetHidden(
            state.editJournal,
            params.subUnitId,
            hidden === true || hidden === 1,
            originallyHidden,
          )
        }
      } else if (typeof params.subUnitId === 'string' && typeof params.name === 'string') {
        const originalName = state.file.sheets.find((sheet) => sheet.id === params.subUnitId)?.name
        // The live sync matches series refs against live sheet names, so
        // in-memory refs must follow the rename (the file's own c:f refs
        // are rewritten independently at save time).
        const previousName =
          state.editJournal.sheets.renamed.get(params.subUnitId) ??
          state.editJournal.sheets.added.get(params.subUnitId)?.name ??
          originalName
        recordSheetRename(state.editJournal, params.subUnitId, params.name, originalName)
        if (previousName !== undefined && previousName !== params.name) {
          renameChartRefsForSheet(state, previousName, params.name)
        }
      }
      setPendingEdits(journalSize(state.editJournal))
      return
    }
    // Move-range carries its sheet ids inside from/to, not at top level.
    if (event.id === MOVE_RANGE_MUTATION) {
      const move = event.params as
        | {
            from?: { subUnitId?: string; value?: unknown }
            to?: { subUnitId?: string; value?: unknown }
            fromRange?: IRange
            toRange?: IRange
          }
        | undefined
      const fromSheet = move?.from?.subUnitId ?? params.subUnitId
      const toSheet = move?.to?.subUnitId ?? params.subUnitId
      const fromRange = move?.fromRange ?? matrixBounds(move?.from?.value)
      const toRange = move?.toRange ?? matrixBounds(move?.to?.value)
      if (fromSheet && fromRange) journalRangeSnapshot(runtime, state, fromSheet, fromRange)
      if (toSheet && toRange) journalRangeSnapshot(runtime, state, toSheet, toRange)
      // what follows a block to another sheet is not modelled
      if (fromSheet && fromSheet === toSheet && fromRange && toRange) {
        recordRangeMove(runtime, state, fromSheet, fromRange, toRange, isUndo(event.params))
        refreshLazyVisuals(state)
      }
      // Moved cells feed charts too, same as value mutations.
      if (fromSheet && fromRange) queueChartDataSync(fromSheet, fromRange)
      if (toSheet && toRange) queueChartDataSync(toSheet, toRange)
      setPendingEdits(journalSize(state.editJournal))
      return
    }
    // Workbook-level: defined-name mutations carry no subUnitId.
    if (DEFINED_NAME_MUTATIONS.has(event.id)) {
      if (onlyFollows(params)) return
      recordDefinedNamesChange(state.editJournal)
      setPendingEdits(journalSize(state.editJournal))
      return
    }
    // The sheets-note mutations name their sheet `sheetId`, not
    // `subUnitId` — they must be handled before the generic subUnitId
    // guard, which silently swallowed every note edit (notes changed on
    // screen but never reached the save).
    if (NOTE_MUTATIONS.has(event.id)) {
      if (onlyFollows(params)) return
      const noteSheetId = (params as { sheetId?: string }).sheetId ?? params.subUnitId
      if (noteSheetId) {
        recordNoteChange(state.editJournal, noteSheetId)
        setPendingEdits(journalSize(state.editJournal))
      }
      return
    }
    if (!params.subUnitId) return
    if (axisAttr) {
      const attrParams = event.params as {
        ranges?: IRange[]
        rowHeight?: number | Record<number, number>
        colWidth?: number | Record<number, number>
        autoHeightInfo?: number | Record<number, number>
      }
      const uniform = axisAttr.axis === 'row' ? attrParams.rowHeight : attrParams.colWidth
      const toFileSize = (pixels: number): number =>
        axisAttr.axis === 'row'
          ? Math.round(pixels * 0.75 * 100) / 100
          : pixelsToCharacterWidth(pixels)
      for (const range of attrParams.ranges ?? []) {
        const start = axisAttr.axis === 'row' ? range.startRow : range.startColumn
        const end = axisAttr.axis === 'row' ? range.endRow : range.endColumn
        if (!Number.isInteger(start) || !Number.isInteger(end) || end < start) continue
        const sizeKind = axisAttr.axis === 'row' ? 'set-row-size' : 'set-col-size'
        if (axisAttr.kind === 'hidden') {
          recordStructuralOp(state.editJournal, params.subUnitId, {
            kind: axisAttr.axis === 'row' ? 'set-rows-hidden' : 'set-cols-hidden',
            start,
            end,
            hidden: axisAttr.hidden === true,
          })
        } else {
          // Setting an explicit height ALSO emits the auto-size mutation with
          // autoHeightInfo=0 (auto off) — only auto ON resets the height.
          const sizes = axisAttr.kind === 'auto-size' ? attrParams.autoHeightInfo : uniform
          const sizeOf = (line: number): number | null | undefined => {
            const size = typeof sizes === 'number' ? sizes : sizes?.[line]
            if (axisAttr.kind === 'auto-size') return size === 1 ? null : undefined
            return typeof size === 'number' ? toFileSize(size) : undefined
          }
          // an undo names each line's size: one op a run of equal lines
          let first = start
          for (let line = start; line <= end; line += 1) {
            const size = sizeOf(line)
            if (line < end && sizeOf(line + 1) === size) continue
            if (size !== undefined)
              recordStructuralOp(state.editJournal, params.subUnitId, {
                kind: sizeKind,
                start: first,
                end: line,
                size,
              })
            first = line + 1
          }
        }
      }
      // Resizes and hidden lines move the automatic page boundaries.
      if (pageBreakLayersRef.current.has(params.subUnitId)) {
        installPageBreakLayers(params.subUnitId)
      }
      setPendingEdits(journalSize(state.editJournal))
      return
    }
    if (FILTER_MUTATIONS.has(event.id)) {
      if (!onlyFollows(params)) recordFilterChange(state.editJournal, params.subUnitId)
      if (pageBreakLayersRef.current.has(params.subUnitId)) installPageBreakLayers(params.subUnitId)
      setPendingEdits(journalSize(state.editJournal))
      return
    }
    if (CF_MUTATIONS.has(event.id) || DV_MUTATIONS.has(event.id)) {
      if (onlyFollows(params)) return
      const record = CF_MUTATIONS.has(event.id) ? recordCfChange : recordDvChange
      record(state.editJournal, params.subUnitId)
      setPendingEdits(journalSize(state.editJournal))
      return
    }
    if (event.id === SET_FROZEN_MUTATION) {
      // Recording from the mutation (not the ribbon handler) keeps the
      // journal in step with Univer's undo/redo of the freeze.
      const freeze = event.params as
        { subUnitId?: string; ySplit?: number; xSplit?: number } | undefined
      if (freeze?.subUnitId && !isSheetRemoved(state.editJournal, freeze.subUnitId)) {
        recordPageSetup(state.editJournal, freeze.subUnitId, {
          frozenRows: Math.max(0, freeze.ySplit ?? 0),
          frozenColumns: Math.max(0, freeze.xSplit ?? 0),
        })
        setPendingEdits(journalSize(state.editJournal))
      }
      return
    }
    if (event.id === TOGGLE_GRIDLINES_MUTATION) {
      const gridlines = event.params as { subUnitId?: string; showGridlines?: number } | undefined
      if (
        gridlines?.subUnitId &&
        gridlines.showGridlines !== undefined &&
        !isSheetRemoved(state.editJournal, gridlines.subUnitId)
      ) {
        recordPageSetup(state.editJournal, gridlines.subUnitId, {
          showGridlines: gridlines.showGridlines === 1,
        })
        setPendingEdits(journalSize(state.editJournal))
      }
      return
    }
    if (event.id === SET_ZOOM_OPERATION || event.id === SET_ZOOM_COMMAND) {
      // Excel persists the normal-view zoom in the file; without this the
      // save keeps the stored zoom and the post-save session reload snaps
      // the view back to it.
      const zoom = event.params as { subUnitId?: string; zoomRatio?: number } | undefined
      if (
        zoom?.subUnitId &&
        typeof zoom.zoomRatio === 'number' &&
        Number.isFinite(zoom.zoomRatio) &&
        !isSheetRemoved(state.editJournal, zoom.subUnitId)
      ) {
        recordPageSetup(state.editJournal, zoom.subUnitId, {
          zoomScale: Math.min(400, Math.max(10, Math.round(zoom.zoomRatio * 100))),
        })
        setPendingEdits(journalSize(state.editJournal))
      }
      return
    }
    const cellMove = cellMoveOf(event.id, params)
    // only a CSV or TSV Save asks where a cell stood
    if (cellMove && state.file.textDelimiter)
      recordCellMove(state.editJournal.cellMoves, params.subUnitId, cellMove)
    if (event.id === REORDER_RANGE_MUTATION) {
      if (params.range) {
        journalRangeSnapshot(runtime, state, params.subUnitId, params.range, params.order)
        // Sorted cells feed charts too, same as value mutations.
        queueChartDataSync(params.subUnitId, params.range)
        setPendingEdits(journalSize(state.editJournal))
      }
      return
    }
    if (rowColumn || event.id === MOVE_ROWS_MUTATION) {
      if (!cellMove || !('index' in cellMove)) return
      const structuralOp = cellMove
      const structuralSheetId = params.subUnitId
      // Refs are matched by live sheet name (they follow renames).
      const structuralSheetName =
        runtime.univerAPI
          .getActiveWorkbook()
          ?.getSheetBySheetId(structuralSheetId)
          ?.getSheetName() ??
        state.file.sheets.find((sheet) => sheet.id === structuralSheetId)?.name
      const refills = recordStructuralOp(
        state.editJournal,
        structuralSheetId,
        structuralOp,
        structuralSheetName,
        isUndo(params),
      )
      restoring = refills ? { step: topStep(), filled: false } : undefined
      holdTableFilter(runtime, lazyWorkbookRef, event)
      // File visuals shift on-screen too (the save shifts the file's own
      // anchors and c:f refs independently); keeping the in-memory copy in
      // the new space keeps the preview and the live data sync honest.
      state.file.visuals.forEach((visual, at) => {
        state.file.visuals[at] = shiftVisualForStructuralOp(
          visual,
          structuralSheetId,
          structuralSheetName,
          structuralOp,
        )
      })
      refreshLazyVisuals(state)
      moveLinks(state.hyperlinkTargets, structuralSheetId, structuralSheetName ?? '', structuralOp)
      const filter = state.filterOrigins.get(structuralSheetId)
      if (filter)
        state.filterOrigins.set(
          structuralSheetId,
          movedWith(structuralOp, 'filter', filter, (origin) =>
            mapFilterRange(origin, structuralOp),
          ),
        )
      // Allow-edit ranges are kept in screen space; the page-break
      // overlay's boundaries moved with the rows/columns too.
      const protectedRanges = state.sheetProtectedRanges.get(structuralSheetId)
      if (protectedRanges)
        state.sheetProtectedRanges.set(
          structuralSheetId,
          movedWith(structuralOp, 'allow-edit', protectedRanges, (ranges) =>
            mapProtectedRanges(ranges, [structuralOp]),
          ),
        )
      if (pageBreakLayersRef.current.has(structuralSheetId)) {
        installPageBreakLayers(structuralSheetId)
      }
      // Univer shifted its installed cells itself, but the loaded-range
      // bookkeeping and frozen strip are now stale — refetch the viewport
      // through the updated coordinate mapping. Moves are exempt: they
      // are gated to fully loaded sheets, and the refetch would re-install
      // cells through undoable commands, burying the move's undo entry.
      if (structuralOp.kind !== 'move-rows') {
        state.loadedRanges.delete(params.subUnitId)
        state.frozenStripKeys.delete(params.subUnitId)
      }
      // Pinned closure values shift with the model; pinned formulas are
      // dropped — Univer rewrote their references in the model, so a
      // stale snapshot must not be re-applied after eviction.
      const pinnedClosure = state.closure.pinned.get(params.subUnitId)
      if (pinnedClosure && 'index' in structuralOp) {
        const shifted = shiftPinnedCells(pinnedClosure, structuralOp)
        for (const [key, cell] of [...shifted]) {
          if (cell.f !== undefined) shifted.delete(key)
        }
        state.closure.pinned.set(params.subUnitId, shifted)
      }
      // The recalc fallback reads the on-disk file; structural edits
      // desync every coordinate, so its overlays must not re-apply.
      state.recalc.overlay.clear()
      state.recalc.formulaCells.clear()
      const activeSheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
      if (activeSheet?.getSheetId() === params.subUnitId) {
        void loadVisibleRange(runtime, lazyWorkbookRef, activeSheet, setMessage)
      }
      setPendingEdits(journalSize(state.editJournal))
      return
    }
    if (merge) {
      for (const range of params.ranges ?? []) {
        if (range.endRow < range.startRow || range.endColumn < range.startColumn) continue
        recordStructuralOp(state.editJournal, params.subUnitId, {
          kind: merge,
          range: {
            startRow: range.startRow,
            endRow: range.endRow,
            startColumn: range.startColumn,
            endColumn: range.endColumn,
          },
        })
      }
      setPendingEdits(journalSize(state.editJournal))
      return
    }
    // Copy-sheet batches a large source's cellData into follow-up chunk
    // mutations; the save clones the worksheet part, so journaling them
    // as edits would duplicate (and re-encode) content the clone covers.
    // A >20k-cell paste (and its undo/redo) splits into chunks with the
    // same flag but runs them as plain mutations; copy-sheet's real local
    // pass is the idle re-run, which carries onlyLocal.
    const chunkOptions = event.options as { onlyLocal?: boolean } | undefined
    if (
      (event.params as { __splitChunk__?: boolean } | undefined)?.__splitChunk__ &&
      chunkOptions?.onlyLocal
    ) {
      return
    }
    // the journal has the edits of the deleted lines back; their other cells are the file's
    const filling = event.id === SET_RANGE_VALUES_MUTATION ? restore() : undefined
    if (filling?.filled === false) {
      filling.filled = true
      const bounds = cellValueBounds(params.cellValue)
      if (bounds) queueChartDataSync(params.subUnitId, bounds)
      return
    }
    const recorded =
      event.id === SET_NUMFMT_MUTATION
        ? recordSetNumfmt(state.editJournal, params.subUnitId, params)
        : event.id === REMOVE_NUMFMT_MUTATION
          ? recordRemoveNumfmt(
              state.editJournal,
              params.subUnitId,
              params,
              shownFormats(runtime, params.subUnitId),
            )
          : recordSetRangeValues(
              state.editJournal,
              params.subUnitId,
              params.cellValue,
              sharedFormulaResolverFor(runtime, params.subUnitId),
            )
    if (recorded.length === 0) return
    setPendingEdits(journalSize(state.editJournal))
    const contentEdited = recorded.some((entry) => entry.hasValue || entry.formula !== undefined)
    if (contentEdited) {
      const valueEntries = recorded.filter((entry) => entry.hasValue || entry.formula !== undefined)
      queueChartDataSync(params.subUnitId, {
        startRow: Math.min(...valueEntries.map((entry) => entry.row)),
        endRow: Math.max(...valueEntries.map((entry) => entry.row)),
        startColumn: Math.min(...valueEntries.map((entry) => entry.column)),
        endColumn: Math.max(...valueEntries.map((entry) => entry.column)),
      })
      // Sparkline values read live from the grid — re-render them too.
      if (
        state.editJournal.sparklineAdds.length > 0 ||
        state.file.sheets.some((sheet) => sheet.sparklines.length > 0)
      ) {
        queueSparklineInstall(runtime, lazyWorkbookRef, sparklineDisposablesRef, sparklineTimerRef)
      }
    }
    if (
      !state.formulaMode &&
      contentEdited &&
      state.closure.status === 'unavailable' &&
      state.recalc.failures < RECALC_MAX_FAILURES
    ) {
      queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
    } else if (
      !state.formulaMode &&
      state.closure.status !== 'active' &&
      recorded.some((entry) => entry.formula)
    ) {
      setMessage(t('appFormulaRecordedPartial'))
    }
  })
}

interface StructuralListenerDeps {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly fullLoadRunning: RefObject<boolean>
  readonly chrome: SheetsChrome
}

export function installStructuralListener(deps: StructuralListenerDeps) {
  const { runtime, lazyWorkbookRef, setMessage, fullLoadRunning, chrome } = deps
  return runtime.univerAPI.addEvent(runtime.univerAPI.Event.BeforeCommandExecute, (event) => {
    const state = lazyWorkbookRef.current
    if (journalSuppression.active || !state) return
    // a command refused below never ends; the next one starts anew
    if (REFILTER_COMMAND_PATTERN.test(event.id)) endCommandStep = watchKeptState(runtime, state)
    const cut = holdToExcelLimits(event.id, event.params, runtime, state, pendingCopySource)
    if (cut) setMessage(cut)
    const options = event.options as { fromFormula?: boolean } | undefined
    // Clipboard, formatting and autofill can dispatch mutations directly.
    // Refuse chart-sheet writes before any model or journal change.
    if (
      !options?.fromFormula &&
      (event.id === COPY_SHEET_COMMAND ||
        event.id === SET_RANGE_VALUES_COMMAND ||
        STRUCTURAL_EDIT_COMMAND_PATTERN.test(event.id) ||
        (event.id.startsWith('sheet.mutation.') &&
          !SHEET_LIFECYCLE_MUTATIONS.has(event.id) &&
          event.id !== 'sheet.mutation.set-worksheet-row-auto-height') ||
        DV_MUTATIONS.has(event.id))
    ) {
      const params = event.params as
        | {
            subUnitId?: string
            from?: { subUnitId?: string }
            to?: { subUnitId?: string }
          }
        | undefined
      const sheetIds =
        event.id === MOVE_RANGE_MUTATION
          ? [params?.from?.subUnitId, params?.to?.subUnitId]
          : [
              params?.subUnitId ??
                runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId(),
            ]
      if (state.file.sheets.some((sheet) => sheet.chartSheet && sheetIds.includes(sheet.id))) {
        event.cancel = true
        setMessage(
          t(event.id === COPY_SHEET_COMMAND ? 'appChartSheetNoDuplicate' : 'appChartSheetNoEdit'),
        )
        return
      }
    }
    if (event.id === SET_RANGE_VALUES_COMMAND || event.id === SET_RANGE_VALUES_MUTATION) {
      // Quadratic array-criteria formulas (distinct-count COUNTIF idioms
      // over 80k+ rows) freeze the main-thread formula engine for
      // minutes; block them at the edit gate. The AI path is rejected
      // earlier with a model-facing message — this covers typing, and the
      // mutation id covers paste/autofill, which apply mutations directly.
      // Engine-derived mutations (result apply, reference rewrites) carry
      // fromFormula and only restate formulas that already passed.
      if (options?.fromFormula) return
      const params = event.params as
        { subUnitId?: string; value?: unknown; cellValue?: unknown } | undefined
      const formulas = collectCellFormulaTexts(params?.value ?? params?.cellValue)
      if (!formulas.every(fitsFormula)) {
        event.cancel = true
        setMessage(t('appFormulaTooLong'))
        return
      }
      if (formulas.length > 0) {
        const subUnitId =
          params?.subUnitId ?? runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
        const hostName =
          state.file.sheets.find((candidate) => candidate.id === subUnitId)?.name ?? ''
        const costSheets = state.file.sheets.map((candidate) => ({
          name: candidate.name,
          rows: candidate.rowCount,
          columns: candidate.columnCount,
        }))
        if (
          formulas.some((formula) => quadraticFormulaError(formula, hostName, costSheets) !== null)
        ) {
          event.cancel = true
          setMessage(t('appFormulaTooExpensive'))
        }
      }
      return
    }
    if (CF_RULE_COMMAND_PATTERN.test(event.id)) {
      // The Univer panel offers rules base OOXML cannot hold (x14-only
      // icon sets, date-occurring, equal/notEqual average, …); block them
      // here instead of failing the whole save later.
      const rule = (
        event.params as
          | {
              rule?: { rule?: Record<string, unknown> & { type?: string; config?: unknown } }
            }
          | undefined
      )?.rule?.rule
      if (rule?.type === 'iconSet' && !iconSetSaveable(rule.config)) {
        event.cancel = true
        setMessage(t('appIconSetUnsupported'))
        return
      }
      if (rule && cfRuleUnsaveableReason(rule) !== null) {
        event.cancel = true
        setMessage(t('appCfRuleUnsaveable'))
        return
      }
    }
    if (STRUCTURAL_EDIT_COMMAND_PATTERN.test(event.id)) {
      // Row/column inserts/removals and merges are allowed in every load
      // mode: viewport reads translate screen ↔ file coordinates through
      // the journaled operation stream (view-transform.ts), and the save
      // replays the same stream against the file. Sheets carrying pivot
      // tables are the exception — a shift would desync the baked pivot
      // output from its definition.
      const subUnitId =
        (event.params as { subUnitId?: string } | undefined)?.subUnitId ??
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
      const sheet = state.file.sheets.find((candidate) => candidate.id === subUnitId)
      if (subUnitId !== undefined && pivotAreas(state, subUnitId).length > 0) {
        event.cancel = true
        setMessage(t('appPivotSheetNoStructural'))
        return
      }
      // The save refuses shifts on a sheet a file's PivotTable reads its data from, and a new
      // one's area does not move with them.
      if (
        sheet &&
        /^sheet\.command\.(insert|remove)-(row|col)/.test(event.id) &&
        pivotSourceSheetName(state, sheet.id) !== null
      ) {
        event.cancel = true
        setMessage(t('appPivotSourceNoStructural'))
      }
      return
    }
    if (changesPivotCells(runtime, state, event)) {
      event.cancel = true
      setMessage(t('appPivotCellNoEdit'))
      return
    }
    if (
      SORT_COMMAND_PATTERN.test(event.id) ||
      FILTER_COMMAND_PATTERN.test(event.id) ||
      event.id === OPEN_FILTER_PANEL_OPERATION ||
      event.id === MOVE_RANGE_COMMAND ||
      event.id === MOVE_ROWS_COMMAND ||
      RANGE_SHIFT_COMMAND_PATTERN.test(event.id)
    ) {
      const subUnitId =
        (event.params as { subUnitId?: string } | undefined)?.subUnitId ??
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
      const isAddedSheet = subUnitId !== undefined && state.editJournal.sheets.added.has(subUnitId)
      const isFilter =
        FILTER_COMMAND_PATTERN.test(event.id) || event.id === OPEN_FILTER_PANEL_OPERATION
      // Filtering only hides rows, so it is safe on the complete data
      // even without live formulas — after a full preload it unlocks.
      // The panel itself is also gated: opened mid-stream it builds its
      // by-value counts from whatever happens to be loaded and reports
      // them as the column's content (24 rows of a value
      // whose real count was 125, 2 008 phantom blanks).
      if (isFilter && !isAddedSheet && !state.flags.preloadComplete) {
        event.cancel = true
        // A silent footer note read as "filtering is broken" — raise an
        // explicit offer to fully load instead.
        if (fullLoadRunning.current || state.formulaMode) {
          // formula-mode workbooks preload automatically at open — the
          // gate only holds during that brief window
          setMessage(t('appFullLoadRunning'))
        } else {
          const totalCells = state.file.sheets.reduce(
            (sum, sheet) => sum + sheet.rowCount * sheet.columnCount,
            0,
          )
          chrome.openDialog({
            kind: 'full-load',
            tooLarge: totalCells > FULL_LOAD_MAX_CELLS,
          })
        }
        return
      }
      // Sorting and range moves read/rewrite model content: partially
      // streamed data would silently produce wrong results, and in
      // value mode a rewrite would detach formula cells from their
      // sidecar-held formulas — those stay gated on formula mode.
      if (!isFilter && !isAddedSheet && (!state.formulaMode || !state.flags.preloadComplete)) {
        event.cancel = true
        setMessage(t('appNeedFullLoadSort'))
        return
      }
      if (
        (event.id === MOVE_RANGE_COMMAND ||
          event.id === MOVE_ROWS_COMMAND ||
          RANGE_SHIFT_COMMAND_PATTERN.test(event.id)) &&
        pivotAreas(state, subUnitId ?? '').length > 0
      ) {
        event.cancel = true
        setMessage(t('appPivotSheetNoMove'))
        return
      }
      if (
        (event.id === MOVE_ROWS_COMMAND || RANGE_SHIFT_COMMAND_PATTERN.test(event.id)) &&
        pivotSourceSheetName(state, subUnitId ?? '') !== null
      ) {
        event.cancel = true
        setMessage(t('appPivotSourceNoStructural'))
        return
      }
      if (event.id === MOVE_RANGE_COMMAND && laysTableOnTable(runtime, event, subUnitId ?? '')) {
        event.cancel = true
        const locale = runtime.univer.__getInjector().get(LocaleService)
        setMessage(locale.t('sheets-table-ui.tableRangeWithOtherTableError'))
        return
      }
      if (FILTER_AREA_COMMAND_PATTERN.test(event.id) && subUnitId !== undefined) {
        const to = (event.params ?? {}) as { range?: IRange }
        // the save has no place for a sheet's filter that reaches beyond a table
        const reaches = !!to.range && tableOverlapping(state, subUnitId, to.range, true) !== null
        const ofTable = state.filterOrigins.get(subUnitId)?.origin === 'table'
        if (to.range) to.range = filterAreaFor(state, subUnitId, to.range) ?? to.range
        if (!reaches && !ofTable) return
        event.cancel = true
        showToast(t(ofTable ? 'appTableFilterNoEdit' : 'appAutoFilterCreateFailed'), 'info')
      }
      return
    }
    if (event.id === SET_TABLE_FILTER_COMMAND) {
      event.cancel = true
      showToast(t('appTableFilterNoEdit'), 'info')
      return
    }
    if (event.id === AUTO_FILL_COMMAND && !state.flags.preloadComplete) {
      const target = (event.params as { targetRange?: IRange } | undefined)?.targetRange
      const subUnitId =
        (event.params as { subUnitId?: string } | undefined)?.subUnitId ??
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
      const sheet = state.file.sheets.find((candidate) => candidate.id === subUnitId)
      const loaded = subUnitId === undefined ? undefined : state.loadedRanges.get(subUnitId)
      const ops =
        subUnitId === undefined ? [] : (state.editJournal.structuralOps.get(subUnitId) ?? [])
      const beyondRow = sheet === undefined ? 0 : sheet.rowCount + netAxisDelta(ops, 'row')
      const beyondColumn = sheet === undefined ? 0 : sheet.columnCount + netAxisDelta(ops, 'column')
      const covered =
        target !== undefined &&
        (target.startRow >= beyondRow ||
          target.startColumn >= beyondColumn ||
          (loaded !== undefined &&
            target.startRow >= loaded.startRow &&
            target.endRow <= loaded.endRow &&
            target.startColumn >= loaded.startColumn &&
            target.endColumn <= loaded.endColumn))
      if (!covered) {
        event.cancel = true
        setMessage(t('appAutofillStreaming'))
      }
      return
    }
    const editsFormats = CF_EDIT_COMMAND_PATTERN.test(event.id)
    if (editsFormats || DV_EDIT_COMMAND_PATTERN.test(event.id)) {
      const applied = editsFormats ? state.appliedCfSheets : state.appliedDvSheets
      const subUnitId =
        (event.params as { subUnitId?: string } | undefined)?.subUnitId ??
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
      const isAddedSheet = subUnitId !== undefined && state.editJournal.sheets.added.has(subUnitId)
      // The save rewrites the whole section from Univer's model, so the
      // file's own rules must be in the model before any edit.
      if (!isAddedSheet && (subUnitId === undefined || !applied.has(subUnitId))) {
        event.cancel = true
        setMessage(t(editsFormats ? 'appSheetStillIndexing' : 'appDvNeedsIndexed'))
      }
      return
    }
    if (STRUCTURE_LOCK_COMMANDS.has(event.id) && workbookStructureLocked(state)) {
      event.cancel = true
      setMessage(t('appWorkbookStructureLocked'))
      return
    }
    if (event.id === COPY_SHEET_COMMAND) {
      const subUnitId =
        (event.params as { subUnitId?: string } | undefined)?.subUnitId ??
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
      const isAddedSheet = subUnitId !== undefined && state.editJournal.sheets.added.has(subUnitId)
      // The Univer-side copy clones only the resident window of a
      // streamed source; the insert-sheet handler below aliases the copy
      // to its source so the rest streams in like any other sheet.
      const sheet = subUnitId === undefined ? undefined : lazySheetMeta(state, subUnitId)
      if (sheet && pivotAreas(state, sheet.id).length > 0) {
        event.cancel = true
        setMessage(t('appPivotSheetNoDuplicate'))
        return
      }
      if (sheet && state.sheetCopyProblems?.has(sheet.id)) {
        event.cancel = true
        setMessage(t('appDuplicateObjects'))
        return
      }
      // The save clones the worksheet part with its hidden and _xlnm.*
      // scoped names (a filter's _FilterDatabase, print areas) but fails
      // closed on modeled sheet-scoped names — reject those before the
      // copy so the user never sees Duplicate succeed and ⌘S fail. The
      // scan of the modeled names is the older-sidecar fallback.
      const sourceIndex = state.file.sheets.findIndex((candidate) => candidate.id === sheet?.id)
      const scopedNames =
        sheet?.hasScopedDefinedNames ??
        (sourceIndex >= 0 &&
          (state.file.definedNames ?? []).some((name) => name.sheetIndex === sourceIndex))
      if (!isAddedSheet && scopedNames) {
        event.cancel = true
        setMessage(t('appDuplicateScopedNames'))
        return
      }
      if (subUnitId !== undefined) pendingCopySource = subUnitId
      return
    }
    if (BLOCKED_COMMAND_PATTERN.test(event.id)) {
      event.cancel = true
      setMessage(t('appMoveRowsColsUnsaved'))
    }
  })
}

/// The grid's cells in a range with the format each shows once its own is gone (its row's or
/// column's, else General). Only the cells the grid holds, walked row by row, so General on a
/// whole column or sheet costs its rows and filled cells; a window not loaded keeps the file's.
function shownFormats(runtime: UniverRuntime, sheetId: string) {
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)?.getSheet()
  if (!worksheet) return undefined
  const cells = worksheet.getCellMatrix()
  return function* (range: CellRange): Generator<[number, number, string]> {
    for (let row = range.startRow; row <= range.endRow; row += 1) {
      for (const key of Object.keys(cells.getRow(row) ?? {})) {
        const column = Number(key)
        if (column < range.startColumn || column > range.endColumn) continue
        const pattern = worksheet.getComposedCellStyle(row, column).n?.pattern || 'General'
        yield [row, column, pattern]
      }
    }
  }
}
