// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { ISetZoomRatioCommandParams } from '@univerjs/sheets-ui'
import { clampZoomPercent } from '../zoom-range'
import type { RefObject, Dispatch, SetStateAction } from 'react'
import {
  cellValueBounds,
  loadVisibleRange,
  hasCellVisuals,
  loadEntireWorkbook,
  queueSparklineInstall,
  RECALC_MAX_FAILURES,
  queueFormulaRecalc,
  VISUAL_UNDO_COMMAND_ID,
} from '../univer-sync'
import {
  journalSuppression,
  holdsVisuals,
  inheritDuplicateFileState,
  UNDO_STEPS,
  type UniverRuntime,
  type LazyWorkbookState,
} from '../univer-state'
import { CELLS_MOVED_MUTATION, onlyFollows, type CellsMovedParams } from '../formula-moves'
import { recordCellsMoved, sheetNamesOf } from '../range-move'
import { holdTableFilter } from '../sheet-gates'
import {
  copyTablesAndFilters,
  dragFilters,
  installFilterRows,
  moveFilters,
} from '../univer-sync/grid-filters'
import { dressNewLines } from '../univer-sync/file-lines'
import { movePivotSources } from '../sheet-pivots'
import { renameChartRefsForSheet } from '../workbook-ops'
import { placeOf, type GridChange } from './change-place'
import type { pendingEditsReporter } from './save-status'
import {
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  IUndoRedoService,
  RANGE_TYPE,
  type IUndoRedoItem,
  type IRange,
  type IWorksheetData,
} from '@univerjs/core'
import type { CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import {
  type CellRange,
  recordSheetDuplicate,
  recordSparklineAdd,
  renameSparklineRefs,
  toSaveSparklineAdds,
  recordSheetInsert,
  recordSheetRemove,
  recordSheetOrderChange,
  recordSheetHidden,
  recordSheetRename,
  journalSize,
  mutationNumber,
  sameMutation,
  recordDefinedNamesChange,
  recordNoteChange,
  recordStructuralOp,
  recordLines,
  undoLines,
  lineRecords,
  movedWith,
  recordFilterChange,
  recordCfChange,
  recordDvChange,
  isSheetRemoved,
  recordPageSetup,
  resolveDuplicateSource,
  shiftVisualForStructuralOp,
  recordSetNumfmt,
  recordRemoveNumfmt,
  recordSetRangeValues,
} from '../edit-journal'
import {
  COPY_SHEET_COMMAND,
  GRID_SIZE_MUTATIONS,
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
  MOVE_ROWS_MUTATION,
  SET_FROZEN_MUTATION,
  TOGGLE_GRIDLINES_MUTATION,
  SET_ZOOM_OPERATION,
  SET_ZOOM_COMMAND,
  pixelsToCharacterWidth,
  REFILTER_COMMAND_PATTERN,
} from '../app-constants'
import { cellMoveOf } from '../cell-moves'
import { watchCutTables } from '../table-references'
import { sharedFormulaResolverFor } from '../shared-formula-journal'
import { mapProtectedRanges, nameNow } from '../moved-file-state'
import { shiftPinnedCells } from '../formula-closure'
import { t } from '../i18n/locale'
import { runningCommand } from './running-command'

export { installStructuralListener } from './command-gates'

interface JournalListenerDeps {
  readonly runtime: UniverRuntime
  readonly editingCellRef: RefObject<boolean>
  readonly setNeedsSave: Dispatch<SetStateAction<boolean>>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly queueChartDataSync: (sheetId: string, bounds: CellBounds) => void
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly setPendingEdits: ReturnType<typeof pendingEditsReporter>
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
  const history = runtime.univer.__getInjector().get(IUndoRedoService) as IUndoRedoService & {
    _getUndoStack(unitId: string): IUndoRedoItem[] | null
  }
  /** the step an Undo or Redo is in, or else the newest one, still on top of the history */
  const topStep = () => history.pitchTopUndoElement()
  /** the steps made while the grid had a part of the workbook: they know no other cells */
  const partSteps = new WeakSet<IUndoRedoItem>()
  // Univer trims the stack before publishing status, even when the count stays the same.
  const subscription = history.undoRedoStatus$.subscribe(() => {
    const state = lazyWorkbookRef.current
    const newest = topStep()
    if (newest && !state?.flags.preloadComplete) partSteps.add(newest)
    const records = state?.editJournal.lineMoves
    if (!state || !records || records.size <= UNDO_STEPS) return
    const expired = new Set(records.keys())
    for (const step of history._getUndoStack(`file-${state.file.sha256}`) ?? [])
      for (const { params } of step.redoMutations)
        if (params) expired.delete(mutationNumber(params))
    // The oldest go first: the newest may belong to a step that is not on the stack yet.
    for (const key of [...expired].slice(0, records.size - UNDO_STEPS)) records.delete(key)
  })
  /** after an Undo or Redo of `step` */
  const fillWhole = (step: ReturnType<typeof topStep>) => {
    const flags = lazyWorkbookRef.current?.flags
    if (!step || !(flags?.preloadRunning || (flags?.preloadComplete && partSteps.has(step)))) return
    flags.loadAgain = true
    flags.preloadComplete = false
    loadEntireWorkbook(runtime, lazyWorkbookRef, setMessage)
  }
  const { Event } = runtime.univerAPI
  const steps = [
    runtime.univerAPI.addEvent(Event.Undo, () => fillWhole(history.pitchTopRedoElement())),
    runtime.univerAPI.addEvent(Event.Redo, () => fillWhole(topStep())),
  ]
  const isUndo = (params: unknown) =>
    topStep()?.undoMutations.some((past) => sameMutation(past.params, params)) ?? false
  /** the Undo that brings deleted rows or columns back; its next cell write fills them */
  let restoring: { step: unknown; filled: boolean } | undefined
  const restore = () => (restoring?.step === topStep() ? restoring : undefined)
  const report = (state: LazyWorkbookState, event: GridChange) =>
    setPendingEdits(journalSize(state.editJournal), placeOf(runtime, event))
  const redrawCellVisuals = (state: LazyWorkbookState) =>
    hasCellVisuals(state) &&
    queueSparklineInstall(runtime, lazyWorkbookRef, sparklineDisposablesRef, sparklineTimerRef)
  /** between the mark that cells will be inserted or deleted and the one that they were */
  let movingCells = false
  installFilterRows(runtime, lazyWorkbookRef)
  const listener = runtime.univerAPI.addEvent(runtime.univerAPI.Event.CommandExecuted, (event) => {
    if (event.id === SET_RANGE_VALUES_MUTATION || event.id === 'sheet.mutation.set-filter-range')
      holdTableFilter(runtime, lazyWorkbookRef, event)
    const grown = GRID_SIZE_MUTATIONS[event.id]
    if (grown) {
      const { unitId, subUnitId } = event.params as { unitId: string; subUnitId: string }
      const state = lazyWorkbookRef.current
      if (state && unitId === `file-${state.file.sha256}`)
        dressNewLines(runtime, state, subUnitId, grown)
      return
    }
    if (journalSuppression.active) return
    // The formula engine re-applies cached results with these execution
    // options; they are derived state, never user edits.
    const options = event.options as { fromFormula?: boolean } | undefined
    if (options?.fromFormula) return
    if (event.id === SET_RANGE_VALUES_MUTATION && onlyFollows(event.params)) return
    if (event.id === 'doc.mutation.rich-text-editing' && editingCellRef.current) {
      const params = event.params as { unitId?: string; isSync?: boolean } | undefined
      if (
        !params?.isSync &&
        (params?.unitId === DOCS_NORMAL_EDITOR_UNIT_ID_KEY ||
          params?.unitId === DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY)
      ) {
        setNeedsSave(true)
        window.desktopApi?.notifyPendingEdits?.('a cell the user is typing in')
      }
      return
    }
    // The copy finished (or failed); a stale source must not claim a
    // later, unrelated insert-sheet.
    if (event.id === COPY_SHEET_COMMAND) {
      runningCommand.copySource = undefined
      return
    }
    if (runningCommand.endStep && REFILTER_COMMAND_PATTERN.test(event.id)) {
      runningCommand.endStep()
      runningCommand.endStep = undefined
      return
    }
    // Undo and Redo of what the journal holds beside the grid: one report for every such step
    if (event.id === VISUAL_UNDO_COMMAND_ID) {
      const { direction } = event.params as { direction: string }
      const state = lazyWorkbookRef.current
      if (!state) return
      const what = `${direction} of a step beside the cells: a table, chart, shape, link or setting`
      setPendingEdits(journalSize(state.editJournal), what)
      // a page setup may be among it, and no mutation tells of that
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
      !FILTER_MUTATIONS.has(event.id) &&
      !CF_MUTATIONS.has(event.id) &&
      !DV_MUTATIONS.has(event.id) &&
      !DEFINED_NAME_MUTATIONS.has(event.id) &&
      !NOTE_MUTATIONS.has(event.id) &&
      event.id !== CELLS_MOVED_MUTATION &&
      event.id !== REORDER_RANGE_MUTATION &&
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
          sheet?: IWorksheetData
        }
      | undefined
    if (params?.unitId !== `file-${state.file.sha256}`) return
    const undone = isUndo(params) ? topStep()!.redoMutations : []
    // the whole step stays while its first mutation does: a later one has a greater number
    const oldest = history._getUndoStack(params.unitId)?.[0]?.redoMutations[0]?.params
    state.editJournal.step = {
      ...(oldest && { oldest: mutationNumber(oldest) }),
      mutation: mutationNumber(params),
      undone: undone.map((one) => mutationNumber(one.params!)),
    }
    if (SHEET_LIFECYCLE_MUTATIONS.has(event.id)) {
      if (event.id === 'sheet.mutation.insert-sheet') {
        const { id, name } = params.sheet!
        const source = runningCommand.copySource
        if (source !== undefined) {
          recordSheetDuplicate(state.editJournal, id, name, source)
          const before = nameNow(state, source)
          for (const group of toSaveSparklineAdds(state.editJournal)) {
            if (group.sheetId !== source) continue
            recordSparklineAdd(state.editJournal, {
              ...group,
              id: `${id}:${state.editJournal.sparklineAdds.length}`,
              sheetId: id,
              cells: renameSparklineRefs(group.cells, before, name),
            })
          }
          inheritDuplicateFileState(state, id, source)
          copyTablesAndFilters(runtime, state, params.sheet!, source)
          if (holdsVisuals(state, source)) setMessage(t('appDuplicateVisuals'))
          runningCommand.copySource = undefined
        } else {
          recordSheetInsert(state.editJournal, id, name, !isUndo(params))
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
      report(state, event)
      if (state.formulaMode) queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
      return
    }
    if (event.id === CELLS_MOVED_MUTATION) {
      const moved = event.params as CellsMovedParams
      movingCells = !moved.op
      for (const [sheetId, bounds] of recordCellsMoved(runtime, state, moved))
        queueChartDataSync(sheetId, bounds)
      if (moved.op) {
        refreshLazyVisuals(state)
        redrawCellVisuals(state)
      }
      dragFilters(state, moved)
      report(state, event)
      queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
      return
    }
    if (movingCells && (event.id === SET_RANGE_VALUES_MUTATION || rowColumn)) return
    // Workbook-level: defined-name mutations carry no subUnitId.
    if (DEFINED_NAME_MUTATIONS.has(event.id)) {
      if (onlyFollows(params)) return
      recordDefinedNamesChange(state.editJournal)
      report(state, event)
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
        report(state, event)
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
        fitted?: true
      }
      const { fitted } = attrParams
      const sizes = attrParams.rowHeight ?? attrParams.colWidth ?? attrParams.autoHeightInfo
      const toFileSize = (pixels: number): number =>
        axisAttr.axis === 'row'
          ? Math.round(pixels * 0.75 * 100) / 100
          : pixelsToCharacterWidth(pixels)
      if (isUndo(params)) undoLines(state.editJournal, params.subUnitId)
      for (const range of isUndo(params) ? [] : (attrParams.ranges ?? [])) {
        const start = axisAttr.axis === 'row' ? range.startRow : range.startColumn
        const end = axisAttr.axis === 'row' ? range.endRow : range.endColumn
        if (!Number.isInteger(start) || !Number.isInteger(end) || end < start) continue
        if (axisAttr.kind === 'hidden') {
          recordLines(state.editJournal, params.subUnitId, {
            kind: axisAttr.axis === 'row' ? 'set-rows-hidden' : 'set-cols-hidden',
            start,
            end,
            hidden: axisAttr.hidden === true,
          })
        } else {
          // Setting an explicit height ALSO emits the auto-size mutation with
          // autoHeightInfo=0 (auto off) — only auto ON resets the height.
          const sizeOf = (line: number): number | null | undefined => {
            const size = typeof sizes === 'number' ? sizes : sizes?.[line]
            if (axisAttr.kind === 'auto-size') return size === 1 ? null : undefined
            return typeof size === 'number' ? toFileSize(size) : undefined
          }
          // AutoFit names each column's width: one op a run of equal lines
          let first = start
          for (let line = start; line <= end; line += 1) {
            const size = sizeOf(line)
            if (line < end && sizeOf(line + 1) === size) continue
            if (size !== undefined)
              recordLines(state.editJournal, params.subUnitId, {
                kind: axisAttr.axis === 'row' ? 'set-row-size' : 'set-col-size',
                start: first,
                end: line,
                size,
                ...(fitted && { fitted }),
              })
            first = line + 1
          }
        }
      }
      // Resizes and hidden lines move the automatic page boundaries.
      if (pageBreakLayersRef.current.has(params.subUnitId)) {
        installPageBreakLayers(params.subUnitId)
      }
      // Univer moves a picture with the cell it stands on, also one that keeps its place
      if (holdsVisuals(state, params.subUnitId)) refreshLazyVisuals(state)
      report(state, event)
      return
    }
    if (FILTER_MUTATIONS.has(event.id)) {
      const { table } = state.filterOrigins.get(params.subUnitId) ?? {}
      if (!onlyFollows(params)) recordFilterChange(state.editJournal, params.subUnitId, table)
      if (pageBreakLayersRef.current.has(params.subUnitId)) installPageBreakLayers(params.subUnitId)
      if (holdsVisuals(state, params.subUnitId)) refreshLazyVisuals(state)
      report(state, event)
      return
    }
    if (CF_MUTATIONS.has(event.id) || DV_MUTATIONS.has(event.id)) {
      if (onlyFollows(params)) return
      const record = CF_MUTATIONS.has(event.id) ? recordCfChange : recordDvChange
      record(state.editJournal, params.subUnitId)
      report(state, event)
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
        report(state, event)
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
        report(state, event)
      }
      return
    }
    if (event.id === SET_ZOOM_OPERATION || event.id === SET_ZOOM_COMMAND) {
      // Excel persists the normal-view zoom in the file; without this the
      // save keeps the stored zoom and the post-save session reload snaps
      // the view back to it.
      const { subUnitId: id, zoomRatio } = event.params as ISetZoomRatioCommandParams
      const { editJournal: journal } = state
      if (isSheetRemoved(journal, id)) return
      const source = resolveDuplicateSource(journal, id)
      const original = state.file.sheets.find((sheet) => sheet.id === source)?.zoomScale ?? 100
      const zoomScale = clampZoomPercent(zoomRatio * 100)
      const { zoomScale: _, ...rest } = journal.pageSetup.get(id) ?? {}
      journal.pageSetup.set(id, zoomScale === original ? rest : { ...rest, zoomScale })
      setPendingEdits(journalSize(journal), '', 'sheet zoom')
      return
    }
    // the marks around a sort tell the journal the rest
    if (event.id === REORDER_RANGE_MUTATION) return
    if (rowColumn || event.id === MOVE_ROWS_MUTATION) {
      const structuralOp = cellMoveOf(event.id, params)
      if (!structuralOp) return
      const structuralSheetId = params.subUnitId
      // Refs are matched by live sheet name (they follow renames).
      const structuralSheetName =
        runtime.univerAPI
          .getActiveWorkbook()
          ?.getSheetBySheetId(structuralSheetId)
          ?.getSheetName() ??
        state.file.sheets.find((sheet) => sheet.id === structuralSheetId)?.name
      const noteCut = isUndo(params) ? undefined : watchCutTables(state)
      // a paste past the grid's end inserts there, which is growth: before the insert is
      // recorded, its rows are the file's next ones
      const end = structuralOp.index + structuralOp.count
      const isGrowth =
        structuralOp.kind === 'insert-rows' &&
        !isUndo(params) &&
        // a person's insert is of whole rows, a paste's of the columns pasted
        params.range?.rangeType !== RANGE_TYPE.ROW &&
        end ===
          runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(structuralSheetId)?.getMaxRows()
      const hidden = isGrowth ? dressNewLines(runtime, state, structuralSheetId, 'row') : []
      const refills = recordStructuralOp(
        state.editJournal,
        structuralSheetId,
        structuralOp,
        structuralSheetName,
        isUndo(params),
        sheetNamesOf(runtime),
      )
      noteCut?.()
      if (hidden.length > 0)
        recordLines(state.editJournal, structuralSheetId, {
          kind: 'set-rows-hidden',
          start: hidden[0]!,
          end: hidden.at(-1)!,
          hidden: true,
        })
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
      redrawCellVisuals(state)
      // a chart over these lines has a point more or less; the one before them, as a range
      // whose last line went ends there
      const from = Math.max(0, structuralOp.index - 1)
      queueChartDataSync(structuralSheetId, {
        startRow: structuralOp.kind.endsWith('rows') ? from : 0,
        endRow: Infinity,
        startColumn: structuralOp.kind.endsWith('rows') ? 0 : from,
        endColumn: Infinity,
      })
      moveFilters(state, structuralSheetId, structuralOp)
      movePivotSources(state, structuralSheetId, structuralOp)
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
      // The save keeps structuralOp beyond the lifetime of its Undo step.
      lineRecords.delete(structuralOp)
      if (pageBreakLayersRef.current.has(structuralSheetId)) {
        installPageBreakLayers(structuralSheetId)
      }
      // Univer shifted its installed cells itself, but the loaded-range
      // bookkeeping and frozen strip are now stale — refetch the viewport
      // through the updated coordinate mapping. A full load has every cell:
      // the refetch would re-install them through undoable commands, burying
      // the undo entry, and have their formulas computed again.
      if (!state.flags.preloadComplete) {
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
      report(state, event)
      queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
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
      report(state, event)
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
              isUndo(params)
                ? inGrid(runtime, params.subUnitId, params.cellValue)
                : params.cellValue,
              sharedFormulaResolverFor(runtime, params.subUnitId),
            )
    if (recorded.length === 0) return
    report(state, event)
    const contentEdited = recorded.some((entry) => entry.hasValue || entry.formula !== undefined)
    if (contentEdited) {
      queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
      const valueEntries = recorded.filter((entry) => entry.hasValue || entry.formula !== undefined)
      queueChartDataSync(params.subUnitId, {
        startRow: Math.min(...valueEntries.map((entry) => entry.row)),
        endRow: Math.max(...valueEntries.map((entry) => entry.row)),
        startColumn: Math.min(...valueEntries.map((entry) => entry.column)),
        endColumn: Math.max(...valueEntries.map((entry) => entry.column)),
      })
      redrawCellVisuals(state)
    }
    if (
      !state.formulaMode &&
      state.closure.status !== 'active' &&
      (state.closure.status !== 'unavailable' || state.recalc.failures >= RECALC_MAX_FAILURES) &&
      recorded.some((entry) => entry.formula)
    ) {
      setMessage(t('appFormulaRecordedPartial'))
    }
  })
  return {
    dispose() {
      for (const one of [listener, ...steps]) one.dispose()
      subscription.unsubscribe()
    },
  }
}

/// The Undo of a paste past the grid's end takes the added lines out first, then empties their cells.
function inGrid(runtime: UniverRuntime, subUnitId: string, cellValue: unknown): unknown {
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(subUnitId)
  if (!sheet || !cellValue) return cellValue
  const before = (end: number) => (entry: [string, unknown]) => Number(entry[0]) < end
  const rows = Object.entries(cellValue).filter(before(sheet.getMaxRows()))
  const isInside = before(sheet.getMaxColumns())
  return Object.fromEntries(
    rows.map(([row, cells]) => [
      row,
      cells && Object.fromEntries(Object.entries(cells as object).filter(isInside)),
    ]),
  )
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
