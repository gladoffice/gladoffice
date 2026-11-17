// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import { EditorNotReadyError } from '@gladoffice/platform'
import type { ChromeActions } from '../../chrome/types'
import { afterFullLoad } from '../after-full-load'
import { delimitedSaveWouldLose } from '../delimited-save'
import { toUniverStyle, preloadEntireWorkbook } from '../univer-sync'
import type { UniverRuntime, LazyWorkbookState } from '../univer-state'
import { IUniverInstanceService, type Workbook, UniverInstanceType } from '@univerjs/core'
import { FindReplaceController } from '@univerjs/find-replace'
import { ILayoutService } from '@univerjs/ui'
import type { WorkbookReadContext } from '../ai/workbook-readers'
import {
  pivotFieldOptions as pivotFieldOptionsImpl,
  getSourceRange as getSourceRangeImpl,
  handleCreatePivot as handleCreatePivotImpl,
  pivotEditInitial as pivotEditInitialImpl,
  handleEditPivotApply as handleEditPivotApplyImpl,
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
  handleCreateConsolidate as handleCreateConsolidateImpl,
  consolidateDefaultReference as consolidateDefaultReferenceImpl,
  handleApplyAdvancedFilter as handleApplyAdvancedFilterImpl,
  handleInsertSymbol as handleInsertSymbolImpl,
  type DataToolsContext,
} from '../data-tools-actions'
import { ensureFormulaDescriptions } from '../formula-descriptions'
import { readLiveFunctionInfos } from '../function-catalog'
import { routeChromeShortcut } from '../chrome-key-route'
import { runCellsChoice } from '../insert-delete-cells'
import type { StatusBarFunc } from '../status-bar-stats'
import {
  activeSheetPdfRequest,
  handleApplyHeaderFooter as handleApplyHeaderFooterImpl,
  type PageLayoutContext,
} from '../page-layout-actions'
import { activeSheetCsvRequest, withSaveStatus, type CsvExportContext } from '../csv-export'
import { t } from '../i18n/locale'
import { solveGoalSeek } from '../goal-seek'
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
  readonly launchAi: (options?: { presetId?: string; instruction?: string }) => void
  readonly runAiPreset: (presetId: string) => void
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
  readonly fullLoadRunning: RefObject<boolean>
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
}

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
    launchAi,
    runAiPreset,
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
    fullLoadRunning,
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
  } = deps
  function loadEntireWorkbook(): void {
    const runtime = univerRef.current
    if (!runtime || fullLoadRunning.current) return
    fullLoadRunning.current = true
    setMessage(t('appFullLoadRunning'))
    void preloadEntireWorkbook(runtime, lazyWorkbookRef, setMessage).finally(() => {
      fullLoadRunning.current = false
    })
  }
  return {
    command: handleRibbonCommand,
    save: () => void handleSave('save'),
    saveAs: () => void handleSave('save-as'),
    undo: () => handleUndo(),
    redo: handleRedo,
    pdfExportRequest: () => activeSheetPdfRequest(pageLayoutContext()),
    csvExportRequest: (format) => activeSheetCsvRequest(csvExportContext(), format),
    textSaveRequest: (format) =>
      withSaveStatus(csvExportContext(), format, async () =>
        format === 'json'
          ? (await import('../table-export')).activeSheetJsonRequest(csvExportContext())
          : activeSheetCsvRequest(csvExportContext(), format),
      ),
    htmlExportRequest: async () =>
      (await import('../table-export')).workbookHtmlRequest(csvExportContext()),
    prepareDelimitedSave: async () => {
      if (!(await commitActiveEditor())) throw new DOMException('', 'AbortError')
      const workbook = univerRef.current?.univerAPI.getActiveWorkbook()
      // the sheet has not started yet: not ready, never a failed save (spreadsheet.md)
      if (!workbook) throw new EditorNotReadyError('The workbook is still opening.')
      const worksheets = workbook.getSheets()
      const state = lazyWorkbookRef.current
      const journal = state?.editJournal
      const visuals =
        state?.file.visuals.some((visual) => !journal?.visualEdits.get(visual.id)?.remove) ||
        journal?.visualAdds.length
      const features =
        !!visuals ||
        worksheets.some(
          (sheet) =>
            sheet.getNotes().length > 0 ||
            sheet.getDataValidations().length > 0 ||
            (
              sheet as unknown as { getConditionalFormattingRules(): unknown[] }
            ).getConditionalFormattingRules().length > 0 ||
            !!sheet.getFilter(),
        ) ||
        !!journal?.tableAdds.length ||
        !!journal?.pivotAdds.length ||
        !!journal?.sparklineAdds.length
      return delimitedSaveWouldLose(
        worksheets.map((sheet) => ({
          ...sheet.getSheet().getConfig(),
          cellData: sheet.getSheet().getCellMatrix().getMatrix(),
        })),
        workbook.getWorkbook().getStyles().toJSON(),
        features,
        state?.file.styles[0] ? toUniverStyle(state.file.styles[0]) : {},
      )
    },
    toggleStatusBarFunc: toggleStatusBarStat,
    isCellEditing,
    routeShortcut: (event) => routeChromeShortcut(univerRef.current, event),
    // The ribbon AI assistant opens the shell's agent dock with the selection.
    toggleAi: () => {
      launchAi()
    },
    runAiPreset,
    sortColumns: sortColumnOptions,
    definedNames: definedNameRows,
    definedNameAction: handleDefinedNameAction,
    pivotFields: (sourceRange) => pivotFieldOptionsImpl(pivotContext(), sourceRange),
    sourceRange: () => getSourceRangeImpl(pivotContext()),
    createPivot: (config) => handleCreatePivotImpl(pivotContext(), config),
    pivotEditSeed: () => pivotEditInitialImpl(pivotContext()),
    editPivot: (config) => handleEditPivotApplyImpl(pivotContext(), config),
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
    createConsolidate: (config) => handleCreateConsolidateImpl(dataToolsContext(), config),
    consolidateDefault: () => consolidateDefaultReferenceImpl(dataToolsContext()),
    applyHeaderFooter: (result) => handleApplyHeaderFooterImpl(pageLayoutContext(), result),
    goalSeek: (setCell, toValue, byCell) => {
      const runtime = univerRef.current
      if (!runtime) return Promise.reject(new Error(t('appWorkbookNotReady')))
      return solveGoalSeek(runtime, { setCell, toValue, byCell })
    },
    protectedRanges: protectedRangesSnapshot,
    applyProtectedRanges,
    applyCells: (mode, choice) => {
      const runtime = univerRef.current
      if (runtime) runCellsChoice(runtime, mode, choice)
    },
    applyAdvancedFilter: (criteria) => handleApplyAdvancedFilterImpl(dataToolsContext(), criteria),
    insertSymbol: (char) => handleInsertSymbolImpl(dataToolsContext(), char),
    insertIcon: (dataUrl, size, name) => handleInsertIconImpl(visualContext(), dataUrl, size, name),
    insertEquation: (dataUrl, width, height) =>
      handleInsertEquationImpl(visualContext(), dataUrl, width, height),
    insertChart: (kind) => void handleInsertChartImpl(visualContext(), kind),
    loadEntireWorkbook,
    fullLoad: async () => {
      const state = lazyWorkbookRef.current
      if (!state || state.flags.preloadComplete) return
      if (!state.flags.preloadRunning) loadEntireWorkbook()
      await afterFullLoad({ lazyWorkbookRef, setMessage }, t('appFullLoadRunning'), async () => {})
    },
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
    closeFindReplace: () =>
      univerRef.current?.univer.__getInjector().get(FindReplaceController).closePanel(),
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
  }
}
