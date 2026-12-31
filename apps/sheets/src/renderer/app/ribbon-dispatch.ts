// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import { activeSheetTarget, type UniverRuntime, type LazyWorkbookState } from '../univer-state'
import type { SheetsChrome } from '../../chrome/store.svelte'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { CsvChoice } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { storeCrossHighlightPreference } from '../cross-highlight'
import type { ApplyOutcome } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { WorkbookVisualObject } from '../../shared/desktop-api'
import type { PivotActionContext } from '../pivot-actions'
import {
  handleRecommendedCharts as handleRecommendedChartsImpl,
  type VisualActionContext,
} from '../visual-actions'
import type { DataToolsContext } from '../data-tools-actions'
import {
  type RibbonCommandContext,
  handleRibbonCommand as handleRibbonCommandImpl,
} from '../ribbon-actions'
import type { PageLayoutContext } from '../header-footer-apply'
import { handleExportCsv as handleExportCsvImpl, type CsvExportContext } from '../csv-export'
import { t } from '../i18n/locale'
import { setManualCalculation, calculateNow, calculateSheet } from '../calc-options'
import type { ChartEditData, ShapeEditChanges, ChartDialogKind } from '../WorkbookVisuals'
import type { selectedChartEcho } from './chrome-echo'

/** the Page Layout commands, Print and Export as PDF: loaded with the first of them, out of
 * Sheets' first open */
const pageLayout = () => import('../page-layout-actions')

export interface RibbonDispatchDeps {
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly runUiOps: (
    ops: readonly WorkbookOperation[],
    successMessage?: string | null,
  ) => Promise<ApplyOutcome>
  readonly traceArrowsRef: RefObject<{ disposables: { dispose(): void }[]; nextId: number }>
  readonly sparklineDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly sparklineTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
  readonly chartEditRef: RefObject<(chartPath: string, edit: ChartEditData) => void>
  readonly shapeEditRef: RefObject<(visualId: string, changes: ShapeEditChanges) => void>
  readonly refreshSelectionFormatRef: RefObject<() => void>
  readonly selectedVisual: WorkbookVisualObject | null
  readonly selectedChart: ReturnType<typeof selectedChartEcho>
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly setChartDialog: Dispatch<
    SetStateAction<{ kind: ChartDialogKind; editKey: string } | null>
  >
  readonly chrome: SheetsChrome
  readonly visualContext: () => VisualActionContext
  readonly setPendingEdits: (count: number, place: string) => void
  readonly dataToolsContext: () => DataToolsContext
  readonly pivotContext: () => PivotActionContext
  readonly pageLayoutContext: () => PageLayoutContext
  readonly csvExportContext: () => CsvExportContext
  readonly setWatchOpen: Dispatch<SetStateAction<boolean>>
  readonly setAccessibilityOpen: Dispatch<SetStateAction<boolean>>
  readonly togglePageBreakPreview: () => void
  readonly crossHighlightVisible: boolean
  readonly setCrossHighlightVisible: Dispatch<SetStateAction<boolean>>
  readonly formulaBarVisible: boolean
  readonly setFormulaBarVisible: Dispatch<SetStateAction<boolean>>
  readonly reopenText: (choice: CsvChoice) => void
}

/// The controller-level ribbon commands (Watch Window, view toggles, calculation) and the
/// context the ribbon dispatcher (ribbon-actions.ts) gets for the rest; the App controller
/// delegates here with the values it reads at call time.
export function ribbonDispatch(deps: RibbonDispatchDeps) {
  const {
    univerRef,
    lazyWorkbookRef,
    runUiOps,
    traceArrowsRef,
    sparklineDisposablesRef,
    sparklineTimerRef,
    chartEditRef,
    shapeEditRef,
    refreshSelectionFormatRef,
    selectedVisual,
    selectedChart,
    setMessage,
    setChartDialog,
    chrome,
    visualContext,
    setPendingEdits,
    dataToolsContext,
    pivotContext,
    pageLayoutContext,
    csvExportContext,
    setWatchOpen,
    setAccessibilityOpen,
    togglePageBreakPreview,
    crossHighlightVisible,
    setCrossHighlightVisible,
    formulaBarVisible,
    setFormulaBarVisible,
    reopenText,
  } = deps
  /** a failed load (offline before the idle fetch) says why; the next use tries again */
  const withPageLayout = <T>(
    run: (actions: typeof import('../page-layout-actions')) => T | Promise<T>,
  ): Promise<T | false> =>
    pageLayout().then(run, (error: unknown) => {
      setMessage(error instanceof Error ? error.message : String(error))
      return false as const
    })
  /** App-scope refs/state bundle for the extracted ribbon dispatcher (ribbon-actions.ts). */
  function ribbonContext(): RibbonCommandContext {
    return {
      univerRef,
      lazyWorkbookRef,
      runOps: runUiOps,
      traceArrowsRef,
      sparklineDisposablesRef,
      sparklineTimerRef,
      chartEditRef,
      shapeEditRef,
      refreshSelectionFormatRef,
      selectedVisual,
      selectedChart,
      setMessage,
      setChartDialog,
      openDialog: (dialog) => chrome.openDialog(dialog),
      openRecommendedCharts: () => {
        void handleRecommendedChartsImpl(visualContext()).then((recommendations) => {
          if (recommendations) chrome.openDialog({ kind: 'recommended-charts', recommendations })
        })
      },
      openChartVideo: () => {
        void import('../chart-video')
          .then(({ selectedFilmGrid }) => selectedFilmGrid(visualContext()))
          .then(
            (grid) => grid && chrome.openDialog({ kind: 'chart-video', grid }),
            (error: unknown) => setMessage(error instanceof Error ? error.message : String(error)),
          )
      },
      setPendingEdits,
      visualContext,
      dataToolsContext,
      pivotContext,
      handlePageLayoutCommand: (rest) => {
        // the sheet and selection the command was chosen on, not where a click went meanwhile
        const target = activeSheetTarget(univerRef.current)
        return withPageLayout((actions) =>
          actions.handlePageLayoutCommand(pageLayoutContext(), rest, target),
        )
      },
      handleExportPdf: () => {
        const { sheet } = activeSheetTarget(univerRef.current)
        return withPageLayout((actions) => actions.handleExportPdf(pageLayoutContext(), sheet))
      },
      handlePrint: () => {
        const { sheet } = activeSheetTarget(univerRef.current)
        return withPageLayout((actions) => actions.handlePrint(pageLayoutContext(), sheet))
      },
      handleExportCsv: (format) => handleExportCsvImpl(csvExportContext(), format),
      // the HTML writer loads on use (docs/spec/conversions.md, Budgets)
      handleExportHtml: async () => {
        // the status shows while the writer loads; handleExportHtml sets it again
        setMessage(t('appHtmlExporting'))
        await (await import('../table-export')).handleExportHtml(csvExportContext())
      },
    }
  }

  function handleRibbonCommand(command: string): void {
    if (command === 'watch-window') {
      setWatchOpen((open) => !open)
      return
    }
    if (command === 'check-accessibility') {
      setAccessibilityOpen((open) => !open)
      return
    }
    if (command === 'toggle-page-break-preview') {
      togglePageBreakPreview()
      return
    }
    // Reopen as…'s `csv-reopen:<delimiter>:<decimal>`; empty: Automatic (spreadsheet.md,
    // CSV delimiter)
    if (command.startsWith('csv-reopen:')) {
      const [delimiter, decimal] = command.slice('csv-reopen:'.length).split(':')
      reopenText({ delimiter: delimiter || undefined, decimal: decimal || undefined })
      return
    }
    if (command === 'toggle-cross-highlight') {
      const next = !crossHighlightVisible
      setCrossHighlightVisible(next)
      storeCrossHighlightPreference(next)
      setMessage(t(next ? 'appCrossHighlightOn' : 'appCrossHighlightOff'))
      return
    }
    if (command === 'toggle-formula-bar') {
      const next = !formulaBarVisible
      document.getElementById('univer-container')?.classList.toggle('formula-bar-hidden', !next)
      setFormulaBarVisible(next)
      setMessage(t(next ? 'appFormulaBarShown' : 'appFormulaBarHidden'))
      return
    }
    const runtime = univerRef.current
    if (command === 'calc-mode:auto' || command === 'calc-mode:manual') {
      if (!runtime) return
      const manual = command === 'calc-mode:manual'
      setManualCalculation(runtime, manual)
      // Excel recalculates when flipping back to automatic.
      if (!manual) calculateNow(runtime)
      setMessage(t(manual ? 'appCalcManualOn' : 'appCalcAutoOn'))
      return
    }
    if (command === 'calculate-now' || command === 'calculate-sheet') {
      if (!runtime) return
      if (command === 'calculate-now') calculateNow(runtime)
      else calculateSheet(runtime)
      setMessage(t('appRecalculated'))
      return
    }
    handleRibbonCommandImpl(ribbonContext(), command)
  }
  return { ribbonContext, handleRibbonCommand }
}
