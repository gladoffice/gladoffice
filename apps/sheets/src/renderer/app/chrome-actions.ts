// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import { EditorNotReadyError } from '@gladoffice/platform'
import type { ChromeActions } from '../../chrome/types'
import { hasOpenEntry } from '../cell-entry'
import { afterFullLoad } from '../after-full-load'
import { liveDelimitedSaveWouldLose } from '../delimited-save'
import { loadEntireWorkbook } from '../univer-sync'
import type { OpExecutorContext } from '../op-executor'
import type { ActiveWorkbook, UniverRuntime, LazyWorkbookState } from '../univer-state'
import { IUniverInstanceService, type Workbook, UniverInstanceType } from '@univerjs/core'
import { closeFind } from '../find-loader'
import { ILayoutService } from '@univerjs/ui'
import type { WorkbookReadContext } from '../ai/workbook-readers'
import {
  pivotFieldOptions as pivotFieldOptionsImpl,
  getSourceRange as getSourceRangeImpl,
  pivotEditInitial as pivotEditInitialImpl,
  handleRefreshPivot as handleRefreshPivotImpl,
  handleCreateSlicer as handleCreateSlicerImpl,
  handleCreateTimeline as handleCreateTimelineImpl,
  handleSlicerToggle as handleSlicerToggleImpl,
  handleSlicerSelectAll as handleSlicerSelectAllImpl,
  handleRemoveSlicer as handleRemoveSlicerImpl,
  handleTimelineRange as handleTimelineRangeImpl,
  handleRemoveTimeline as handleRemoveTimelineImpl,
  type PivotActionContext,
} from '../pivot-actions'
import {
  handleInsertIcon as handleInsertIconImpl,
  handleInsertEquation as handleInsertEquationImpl,
  handleInsertChart as handleInsertChartImpl,
  type VisualActionContext,
} from '../visual-actions'
import {
  activeCellLabel as activeCellLabelImpl,
  goToReference as goToReferenceImpl,
  listDefinedNames as listDefinedNamesImpl,
  handleApplyFormula as handleApplyFormulaImpl,
  handleCreateSubtotal as handleCreateSubtotalImpl,
  handleInsertSymbol as handleInsertSymbolImpl,
  type DataToolsContext,
} from '../data-tools-actions'
import { ensureFormulaDescriptions } from '../formula-descriptions'
import { readLiveFunctionInfos } from '../function-catalog'
import { routeChromeShortcut } from '../chrome-key-route'
import { runCellsChoice } from '../insert-delete-cells'
import type { StatusBarFunc } from '../status-bar-stats'
import { type PageLayoutContext } from '../header-footer-apply'
import { activeSheetCsvRequest, withSaveStatus, type CsvExportContext } from '../csv-export'
import { t } from '../i18n/locale'
import { watchKey, type WatchCell, type WatchRowValue } from '../watch-cells'
import type { DefinedNameRow, DefinedNameAction } from '../dialog-models'
import type { ChartDialogKind, ChartEditData, ChartVectorRead } from '../WorkbookVisuals'

interface ChromeActionDeps {
  readonly handleRibbonCommand: (command: string) => void
  readonly handleSave: (mode: 'save' | 'save-as') => void
  readonly handleUndo: (steps?: number) => Promise<boolean>
  readonly handleRedo: () => Promise<boolean>
  readonly pageLayoutContext: () => PageLayoutContext
  readonly csvExportContext: () => CsvExportContext
  readonly commitActiveEditor: () => Promise<boolean>
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly toggleStatusBarStat: (func: StatusBarFunc) => void
  readonly isCellEditing: () => boolean
  readonly runAiPreset: (presetId: string) => void
  readonly askAi: (instruction: string) => void
  readonly opExecutorContext: (
    runtime: UniverRuntime,
    workbook: ActiveWorkbook,
    state: LazyWorkbookState,
  ) => OpExecutorContext
  readonly sortColumnOptions: () => { label: string; colIndex: number }[]
  readonly definedNameRows: () => {
    names: DefinedNameRow[]
    sheets: { id: string; name: string }[]
    activeSheetId: string | null
  }
  readonly handleDefinedNameAction: (action: DefinedNameAction) => string | null
  readonly pivotContext: () => PivotActionContext
  readonly dataToolsContext: () => DataToolsContext
  readonly anchorCellValue: () => number | string | null
  readonly selectionCellText: () => string
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly protectedRangesSnapshot: () => {
    ranges: readonly { name: string; sqref: string; hasPassword: boolean }[]
    error: string | null
  }
  readonly applyProtectedRanges: (
    ranges: readonly { name: string; sqref: string }[],
  ) => string | null
  readonly visualContext: () => VisualActionContext
  readonly readContext: () => WorkbookReadContext
  readonly chartDialog: { kind: ChartDialogKind; editKey: string } | null
  readonly chartEditRef: RefObject<(chartPath: string, edit: ChartEditData) => void>
  readonly chartVectorRef: RefObject<(chartPath: string, range: string) => Promise<ChartVectorRead>>
  readonly setChartDialog: Dispatch<
    SetStateAction<{ kind: ChartDialogKind; editKey: string } | null>
  >
  readonly resolveWatch: (cell: WatchCell) => WatchRowValue | null
  readonly addWatchSelection: () => void
  readonly setWatchCells: Dispatch<SetStateAction<readonly WatchCell[]>>
  readonly watchCells: readonly WatchCell[]
  readonly setWatchOpen: Dispatch<SetStateAction<boolean>>
  readonly setAccessibilityOpen: Dispatch<SetStateAction<boolean>>
}

// each one by its name, as in visuals-loader.ts
async function fetchDialogActions() {
  const {
    handleApplyAdvancedFilter,
    consolidateDefaultReference,
    handleCreateConsolidate,
    handleApplyHeaderFooter,
    headerFooterOfSheet,
    handleCreatePivot,
    handleEditPivotApply,
    translateHost,
  } = await import('../dialog-actions')
  return {
    handleApplyAdvancedFilter,
    consolidateDefaultReference,
    handleCreateConsolidate,
    handleApplyHeaderFooter,
    headerFooterOfSheet,
    handleCreatePivot,
    handleEditPivotApply,
    translateHost,
  }
}
let dialogActions: Awaited<ReturnType<typeof fetchDialogActions>>

// The chrome calls these at event time; they close over this render's state.
export function createChromeActions(deps: ChromeActionDeps): ChromeActions {
  const {
    handleRibbonCommand,
    handleSave,
    handleUndo,
    handleRedo,
    pageLayoutContext,
    csvExportContext,
    commitActiveEditor,
    univerRef,
    lazyWorkbookRef,
    toggleStatusBarStat,
    isCellEditing,
    runAiPreset,
    askAi,
    opExecutorContext,
    sortColumnOptions,
    definedNameRows,
    handleDefinedNameAction,
    pivotContext,
    dataToolsContext,
    anchorCellValue,
    selectionCellText,
    setMessage,
    protectedRangesSnapshot,
    applyProtectedRanges,
    visualContext,
    readContext,
    chartDialog,
    chartEditRef,
    chartVectorRef,
    setChartDialog,
    resolveWatch,
    addWatchSelection,
    setWatchCells,
    watchCells,
    setWatchOpen,
    setAccessibilityOpen,
  } = deps
  function loadAll(): void {
    if (univerRef.current) loadEntireWorkbook(univerRef.current, lazyWorkbookRef, setMessage)
  }
  async function fullLoad(): Promise<void> {
    const state = lazyWorkbookRef.current
    if (!state || state.flags.preloadComplete) return
    loadAll()
    await afterFullLoad({ lazyWorkbookRef, setMessage }, t('appFullLoadRunning'), async () => {})
  }
  return {
    command: handleRibbonCommand,
    save: () => void handleSave('save'),
    saveAs: () => void handleSave('save-as'),
    undo: () => handleUndo(),
    redo: handleRedo,
    // the PDF layout loads with the first export (page-layout-actions.ts)
    pdfExportRequest: async (sheet) =>
      (await import('../page-layout-actions')).activeSheetPdfRequest(pageLayoutContext(), sheet),
    pdfSheets: async () =>
      (await import('../page-layout-actions')).workbookSheets(pageLayoutContext()),
    csvExportRequest: (format) => activeSheetCsvRequest(csvExportContext(), format),
    textSaveRequest: (format, source) =>
      withSaveStatus(csvExportContext(), format, async () =>
        (await import('../../web/text-save')).textRequest(
          csvExportContext(),
          format,
          source,
          fullLoad,
        ),
      ),
    htmlExportRequest: async () =>
      (await import('../table-export')).workbookHtmlRequest(csvExportContext()),
    prepareDelimitedSave: async () => {
      if (!(await commitActiveEditor())) throw new DOMException('', 'AbortError')
      const workbook = univerRef.current?.univerAPI.getActiveWorkbook()
      // the sheet has not started yet: not ready, never a failed save (spreadsheet.md)
      if (!workbook) throw new EditorNotReadyError('The workbook is still opening.')
      return liveDelimitedSaveWouldLose(workbook, lazyWorkbookRef.current)
    },
    toggleStatusBarFunc: toggleStatusBarStat,
    isCellEditing,
    hasOpenEntry: () => {
      const runtime = univerRef.current
      return hasOpenEntry(runtime?.univerAPI.getActiveWorkbook(), runtime)
    },
    routeShortcut: (event) => routeChromeShortcut(univerRef.current, event),
    runAiPreset,
    sortColumns: sortColumnOptions,
    definedNames: definedNameRows,
    definedNameAction: handleDefinedNameAction,
    pivotFields: (sourceRange) => pivotFieldOptionsImpl(pivotContext(), sourceRange),
    sourceRange: () => getSourceRangeImpl(pivotContext()),
    loadDialogActions: async () => {
      dialogActions = await fetchDialogActions()
    },
    createPivot: (config) => dialogActions.handleCreatePivot(pivotContext(), config),
    editPivot: (config) => dialogActions.handleEditPivotApply(pivotContext(), config),
    pivotEditSeed: () => pivotEditInitialImpl(pivotContext()),
    refreshPivot: () => handleRefreshPivotImpl(pivotContext()),
    activeCell: () => activeCellLabelImpl(dataToolsContext()),
    anchorValue: anchorCellValue,
    selectionText: selectionCellText,
    goToReference: (ref) => goToReferenceImpl(dataToolsContext(), ref),
    listDefinedNames: () => listDefinedNamesImpl(dataToolsContext()),
    applyFormula: (formula) => handleApplyFormulaImpl(dataToolsContext(), formula),
    loadFunctionDescriptions: async () => {
      const runtime = univerRef.current
      if (!runtime) return
      try {
        await ensureFormulaDescriptions(runtime)
      } catch (error: unknown) {
        setMessage(error instanceof Error ? error.message : String(error))
        throw error
      }
    },
    listFunctions: () => {
      const runtime = univerRef.current
      return runtime ? readLiveFunctionInfos(runtime) : []
    },
    createSubtotal: (config) => handleCreateSubtotalImpl(dataToolsContext(), config),
    createConsolidate: (config, isOpen) =>
      dialogActions.handleCreateConsolidate(dataToolsContext(), config, { fullLoad, isOpen }),
    consolidateDefault: () => dialogActions.consolidateDefaultReference(dataToolsContext()),
    applyAdvancedFilter: (criteria) =>
      dialogActions.handleApplyAdvancedFilter(dataToolsContext(), criteria),
    headerFooter: () => dialogActions.headerFooterOfSheet(pageLayoutContext()),
    applyHeaderFooter: (result) =>
      dialogActions.handleApplyHeaderFooter(pageLayoutContext(), result),
    goalSeek: async (setCell, toValue, byCell) => {
      const { solveGoalSeek } = await import('../goal-seek')
      const runtime = univerRef.current
      if (!runtime) throw new Error(t('appWorkbookNotReady'))
      return solveGoalSeek(runtime, { setCell, toValue, byCell })
    },
    protectedRanges: protectedRangesSnapshot,
    applyProtectedRanges,
    applyCells: (mode, choice) => {
      const runtime = univerRef.current
      if (runtime) runCellsChoice(runtime, mode, choice)
    },
    insertSymbol: (char) => handleInsertSymbolImpl(dataToolsContext(), char),
    insertIcon: (dataUrl, size, name) => handleInsertIconImpl(visualContext(), dataUrl, size, name),
    insertEquation: (dataUrl, width, height) =>
      handleInsertEquationImpl(visualContext(), dataUrl, width, height),
    insertChart: (kind) => void handleInsertChartImpl(visualContext(), kind),
    loadEntireWorkbook: loadAll,
    fullLoad,
    translateHost: (capture, lang) => {
      const runtime = univerRef.current
      const state = lazyWorkbookRef.current
      const workbook = runtime?.univerAPI.getActiveWorkbook()
      if (!runtime || !state || !workbook) return null
      const context = opExecutorContext(runtime, workbook, state)
      return dialogActions.translateHost(
        { ...context, commitActiveEditor, fullLoad, askAi },
        capture,
        lang,
      )
    },
    focusGrid: () => univerRef.current?.univer.__getInjector().get(ILayoutService).focus(),
    findWorkbook: () =>
      univerRef.current?.univer
        .__getInjector()
        .get(IUniverInstanceService)
        .getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET) ?? null,
    jumpToRange: (sheetId, bounds) => {
      void import('../ai/workbook-search')
        .then(({ selectWorkbookRange }) =>
          selectWorkbookRange(readContext(), sheetId, bounds, setMessage),
        )
        .catch((error: unknown) =>
          setMessage(error instanceof Error ? error.message : String(error)),
        )
    },
    closeFindReplace: () => {
      if (univerRef.current) closeFind(univerRef.current)
    },
    registerFindContainer: (element) => {
      const disposable = univerRef.current?.univer
        .__getInjector()
        .get(ILayoutService)
        .registerContainerElement(element)
      return () => disposable?.dispose()
    },
    editChart: (edit) => {
      if (chartDialog) chartEditRef.current(chartDialog.editKey, edit)
    },
    readChartVector: (range) =>
      chartDialog
        ? chartVectorRef.current(chartDialog.editKey, range)
        : Promise.reject(new Error(t('appWorkbookNotReady'))),
    closeChartPanel: () => setChartDialog(null),
    createPivotFilter: (filter, picker, field) =>
      filter === 'slicer'
        ? handleCreateSlicerImpl(pivotContext(), picker, field)
        : handleCreateTimelineImpl(pivotContext(), picker, field),
    toggleSlicerMember: (slicerId, member) =>
      handleSlicerToggleImpl(pivotContext(), slicerId, member),
    selectAllSlicer: (slicerId) => handleSlicerSelectAllImpl(pivotContext(), slicerId),
    removeSlicer: (slicerId) => handleRemoveSlicerImpl(pivotContext(), slicerId),
    setTimelineRange: (timelineId, range) =>
      handleTimelineRangeImpl(pivotContext(), timelineId, range),
    removeTimeline: (timelineId) => handleRemoveTimelineImpl(pivotContext(), timelineId),
    resolveWatch,
    addWatchSelection,
    removeWatch: (key) => setWatchCells(watchCells.filter((cell) => watchKey(cell) !== key)),
    closeWatch: () => setWatchOpen(false),
    accessibilityFindings: async () =>
      (await import('../accessibility')).workbookAccessibility(
        univerRef.current,
        lazyWorkbookRef.current,
      ),
    setAltText: (visualId, altText) => visualContext().shapeEditRef.current(visualId, { altText }),
    closeAccessibility: () => setAccessibilityOpen(false),
  }
}
