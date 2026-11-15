// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { SheetsAgentBinding } from './ai/shared-agent-binding'
import { columnLetter, queueVisualInstall, noteSidecarCrash } from './univer-sync'
import { showToast } from './toast-bus'
import {
  commitActiveCellEditor,
  lazySheetScreenExtent,
  type ActiveCellEditor,
  type ActiveWorkbook,
  type LazyWorkbookState,
  type UniverRuntime,
  type UniverWorksheet,
} from './univer-state'
import type { OpExecutorContext } from './op-executor'
import type { PlanContext } from './plan-operations'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import type { SheetsChrome } from '../chrome/store.svelte'
import type { ChromeActions, ChromeSnapshot } from '../chrome/types'

import { BooleanNumber, type ICellData, type IRange, type IStyleData } from '@univerjs/core'
import { IFindReplaceService } from '@univerjs/find-replace'
import { ILayoutService } from '@univerjs/ui'
import '@univerjs/preset-sheets-conditional-formatting/lib/index.css'
import '@univerjs/preset-sheets-data-validation/lib/index.css'
import '@univerjs/preset-sheets-drawing/lib/index.css'
import '@univerjs/preset-sheets-find-replace/lib/index.css'
import '@univerjs/preset-sheets-filter/lib/index.css'
import '@univerjs/preset-sheets-note/lib/index.css'
import '@univerjs/preset-sheets-sort/lib/index.css'
import '@univerjs/preset-sheets-table/lib/index.css'

import { type WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  applyChartStateEdit,
  chartSupportsDataLabels,
  chartSupportsSeriesReplace,
  type CellBounds,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import {
  loadCrossHighlightPreference,
  storeCrossHighlightPreference,
  type CrossHighlightHandle,
} from './cross-highlight'
import type { ApplyOutcome, ChangePlan } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { FrozenSelection } from './ai/tools'
import { parseSheetNavHref } from './ai/sheet-nav'
import {
  boundsToA1,
  clampBoundsToExtent,
  columnScopeHeaders,
  resolveScopeChip,
  type DataExtent,
} from './ai/selection-scope'
import { type Point, type SelectionAskAnchor } from './ai/selection-ask'
import type { WorkbookFile, WorkbookVisualObject } from '../shared/desktop-api'
import { initialSnapshot } from './app-constants'
import type { WorkbookReadContext } from './ai/workbook-readers'
import {
  isSelectionInPivot as isSelectionInPivotImpl,
  type PivotActionContext,
  type PivotEditContext,
} from './pivot-actions'
import {
  handleRecommendedCharts as handleRecommendedChartsImpl,
  type VisualActionContext,
} from './visual-actions'
import { goToReference as goToReferenceImpl, type DataToolsContext } from './data-tools-actions'
import {
  readStatusBarFuncs,
  toggleStatusBarFunc,
  writeStatusBarFuncs,
  type StatusBarFunc,
  type StatusBarStatsFilter,
} from './status-bar-stats'
import {
  handleRibbonCommand as handleRibbonCommandImpl,
  type RibbonCommandContext,
} from './ribbon-actions'
import {
  handleExportPdf as handleExportPdfImpl,
  handlePageLayoutCommand as handlePageLayoutCommandImpl,
  handlePrint as handlePrintImpl,
  type PageLayoutContext,
} from './page-layout-actions'
import { handleExportCsv as handleExportCsvImpl, type CsvExportContext } from './csv-export'
import { effectivePageBreaks, installPageBreakPreview } from './page-break-preview'
import { handleSave as handleSaveImpl, type SaveContext } from './save-actions'
import {
  applyChartEdit as applyChartEditImpl,
  applyShapeEdit as applyShapeEditImpl,
  queueChartDataSync as queueChartDataSyncImpl,
  readChartVector as readChartVectorImpl,
  type VisualSyncContext,
} from './visual-edit-sync'

import { hyperlinkEditAt, journalSize } from './edit-journal'
import { getLang, t } from './i18n/locale'
import { netAxisDelta } from './view-transform'
import { selectionFormatEquals, toSelectionFormat, type SelectionFormat } from './selection-format'
import { calculateNow, calculateSheet, setManualCalculation } from './calc-options'
import type { SlicerUiState, TimelineUiState } from './panel-models'
import { watchKey, type WatchCell, type WatchRowValue } from './watch-cells'
import type { DefinedNameAction, DefinedNameRow } from './dialog-models'
import type {
  ChartDialogKind,
  ChartEditData,
  ChartVectorRead,
  ShapeEditChanges,
} from './WorkbookVisuals'
import {
  convertibleType,
  getChartElementSelection,
  setChartDialogListener,
  setVisualSelectionListener,
  subscribeChartElementSelection,
} from './visual-state'
import { handleSheetsControl, type ControlRequest } from './control'
import { mountUniverRuntime } from './app/univer-mount'
import { lazyWorkbookOpener, type LazyWorkbookOpenerDeps } from './app/open-lazy-workbook'
import { applyHandlers, type ApplyHandlerDeps } from './app/apply-handlers'
import { namesProtection, type NamesProtectionDeps } from './app/names-protection'
import { createChromeActions } from './app/chrome-actions'

// The selection Ask loads on first use (editors.md, Sheets chrome, First open); the
// floating panels are the Svelte chrome's (src/chrome/panels/).
const AiSelectionAsk = lazy(() =>
  import('./ai/AiSelectionAsk').then((m) => ({ default: m.AiSelectionAsk })),
)

export function App({
  queuedWorkbookAtBoot = false,
  chrome,
  agentBinding,
}: {
  queuedWorkbookAtBoot?: boolean
  /** The shell agent dock's binding: the shared surface, launches and citations. */
  agentBinding?: SheetsAgentBinding
  /// The Svelte chrome: this controller publishes its snapshot and actions to it.
  chrome: SheetsChrome
}): React.JSX.Element | null {
  const [initialWorkbook] = useState(() => initialSnapshot(getLang()))
  const adapterRef = useRef(new InMemoryWorkbookAdapter(initialWorkbook))
  const univerRef = useRef<UniverRuntime | null>(null)
  const lazyWorkbookRef = useRef<LazyWorkbookState | null>(null)
  /// Univer undo/redo stack occupancy (subscribed at mount): drives the QAT button gray states
  const [univerHist, setUniverHist] = useState({ canUndo: false, canRedo: false })
  /// Set once Univer boots; mounts the app's Excel-style Find & Replace panel.
  const [findReplaceService, setFindReplaceService] = useState<IFindReplaceService | null>(null)
  /// True while Univer's in-cell editor is open (the shell defers background captures then).
  const editingCellRef = useRef(false)
  useEffect(() => {
    const web = (window as Window & { gladofficeWeb?: { isEditing?: () => boolean } }).gladofficeWeb
    if (!web) return
    web.isEditing = () => editingCellRef.current
    return () => {
      delete web.isEditing
    }
  }, [])
  const visualDisposablesRef = useRef<{ dispose(): void }[]>([])
  const traceArrowsRef = useRef<{ disposables: { dispose(): void }[]; nextId: number }>({
    disposables: [],
    nextId: 0,
  })
  /// Page Break Preview overlay layers per sheet; the sheet-id set drives the
  /// ribbon echo, the ref owns the float DOM disposables.
  const [pageBreakPreviewSheets, setPageBreakPreviewSheets] = useState<ReadonlySet<string>>(
    new Set(),
  )
  const pageBreakLayersRef = useRef<Map<string, { dispose(): void }[]>>(new Map())
  const pageBreakIdRef = useRef(0)
  /// App-level setting, Excel-style: not stored in the file, kept across
  /// workbook switches.
  const [formulaBarVisible, setFormulaBarVisible] = useState(true)
  /// Cross-highlight ("reading mode") of the active row/column, persisted in
  /// localStorage like the auto-save flag; off until the user opts in.
  const [crossHighlightVisible, setCrossHighlightVisible] = useState(loadCrossHighlightPreference)
  const crossHighlightRef = useRef<CrossHighlightHandle | null>(null)
  const visualInstallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sparklineDisposablesRef = useRef<{ dispose(): void }[]>([])
  const sparklineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const visualViewportKeyRef = useRef('')
  const demoVisualDisposablesRef = useRef<{ dispose(): void }[]>([])
  const demoVisualInstallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [_revision, setRevision] = useState(0)
  const [workbookFile, setWorkbookFile] = useState<WorkbookFile | null>(null)
  /// The journal size: a change re-renders the chrome snapshot.
  const [, setPendingEditsState] = useState(0)
  const previousJournalCountRef = useRef(0)
  /// Save is offered while the shell holds unsaved changes: a committed edit
  /// marks them, a clean save clears them. A new workbook offers its first save.
  const [needsSave, setNeedsSave] = useState(false)
  const setPendingEdits = useCallback((count: number) => {
    const previousCount = previousJournalCountRef.current
    previousJournalCountRef.current = count
    setPendingEditsState(count)
    // React suppresses an equal count, but overwriting the same cell/shape is
    // still a new edit that must advance the shell's save generation.
    if (count > 0 || previousCount > 0) {
      setNeedsSave(true)
      window.desktopApi?.notifyPendingEdits?.(Math.max(1, count))
    }
  }, [])
  /// Whether any cell in the workbook has content — the ribbon's one-click AI
  /// action buttons are greyed out on a fully empty sheet.
  const [sheetHasContent, setSheetHasContent] = useState(false)
  const recomputeSheetContent = useCallback(() => {
    setSheetHasContent(() => {
      // A file opened from disk always counts as having content.
      if (lazyWorkbookRef.current) return true
      const workbook = univerRef.current?.univerAPI.getActiveWorkbook()
      if (!workbook) return false
      const snapshot = workbook.getSnapshot()
      for (const sheet of Object.values(snapshot.sheets ?? {})) {
        for (const row of Object.values(sheet.cellData ?? {})) {
          for (const cell of Object.values(row ?? {}) as (ICellData | null | undefined)[]) {
            if (!cell) continue
            if (cell.f || cell.p) return true
            if (cell.v !== undefined && cell.v !== null && String(cell.v) !== '') return true
          }
        }
      }
      return false
    })
  }, [])
  // Open/close of a real file swaps the whole data source; re-evaluate then too.
  useEffect(() => {
    recomputeSheetContent()
  }, [workbookFile, recomputeSheetContent])
  useEffect(() => {
    const saved = (event: Event): void => {
      if ((event as CustomEvent<{ clean?: boolean }>).detail?.clean) {
        setNeedsSave(false)
        setMessage(t('appSaved'))
      }
    }
    window.addEventListener('gladoffice-save-complete', saved)
    return () => window.removeEventListener('gladoffice-save-complete', saved)
  }, [])
  // a save past 1 s: "Saving…" as the status message until it ends (docs/spec/shell.md,
  // Saving shows on the tab); "Saved" or a message set meanwhile stays
  useEffect(() => {
    let shown = ''
    const saving = (event: Event): void => {
      const status = (event as CustomEvent<{ status?: string }>).detail?.status ?? ''
      const previous = shown
      shown = status
      setMessage(status || ((current) => (current === previous ? '' : current)))
    }
    window.addEventListener('gladoffice-saving', saving)
    return () => window.removeEventListener('gladoffice-saving', saving)
  }, [])
  /// Streaming-mode filter gate: the filter panel builds
  /// value counts from whatever happens to be loaded and the apply command is
  /// cancelled, so instead of a silent no-op the user gets an explicit offer
  /// to fully load the workbook first.
  const fullLoadRunning = useRef(false)
  const [message, setMessage] = useState(t('appReadyInitial'))
  const [openingWorkbook, setOpeningWorkbook] = useState(
    () =>
      queuedWorkbookAtBoot ||
      new URLSearchParams(window.location.search).get('openingWorkbook') === '1',
  )
  /// Zoom of the active sheet in percent, echoed by the status-bar slider.
  const [zoomPercent, setZoomPercent] = useState(100)
  const [statusBarFuncs, setStatusBarFuncs] = useState<readonly StatusBarFunc[]>(() =>
    readStatusBarFuncs(localStorage),
  )
  const statusBarFuncsRef = useRef(statusBarFuncs)
  const statusBarStatsFilterRef = useRef<StatusBarStatsFilter | null>(null)
  const toggleStatusBarStat = (func: StatusBarFunc): void => {
    const next = toggleStatusBarFunc(statusBarFuncsRef.current, func)
    statusBarFuncsRef.current = next
    setStatusBarFuncs(next)
    writeStatusBarFuncs(localStorage, next)
    statusBarStatsFilterRef.current?.refresh()
  }
  const [selectionFormat, setSelectionFormat] = useState<SelectionFormat | null>(null)
  const [formatPainterActive, setFormatPainterActive] = useState(false)
  /// A1 label of the active cell, echoed live by the Name Box. Updated from
  /// the same SelectionChanged refresh that keeps selectionFormat current.
  const [activeCellA1, setActiveCellA1] = useState('')
  /// The multi-cell selection the AI composer shows as its scope chip, or null.
  /// A resting single-cell selection carries no intent, so it gets no chip —
  /// only a range the user deliberately dragged or shift-selected does.
  const [aiScope, setAiScope] = useState<FrozenSelection | null>(null)
  const aiScopeRef = useRef(aiScope)
  aiScopeRef.current = aiScope
  const [aiSelectionAskAnchor, setAiSelectionAskAnchor] = useState<SelectionAskAnchor | null>(null)
  const selectionDragRef = useRef<{
    start: Point
    initialRangeKey: string | null
    dragged: boolean
    selectionChanged: boolean
  } | null>(null)
  /// The user clicked × on the scope chip: this run targets the sheet at large.
  /// Re-arms on the next selection change, so a fresh drag means a fresh scope.
  const [aiScopeDismissed, setAiScopeDismissed] = useState(false)
  const aiScopeDismissedRef = useRef(aiScopeDismissed)
  aiScopeDismissedRef.current = aiScopeDismissed
  /// `sheetId!A1` of the scope currently on the chip; the refresh compares
  /// against it so an unchanged selection never resets the dismissed flag.
  const aiScopeKeyRef = useRef<string | null>(null)
  /// The AI panel's open state persists, so a closed panel stays closed next time.
  /// The focused floating visual (chart/shape/image); charts surface a
  /// contextual Chart Design ribbon tab while selected.
  const [selectedVisual, setSelectedVisual] = useState<WorkbookVisualObject | null>(null)
  /// Chart panels (Select Data dialog / format task pane), opened from the
  /// ribbon or the chart context menu, keyed like chart edits.
  const [chartDialog, setChartDialog] = useState<{ kind: ChartDialogKind; editKey: string } | null>(
    null,
  )
  const chartElement = useSyncExternalStore(
    subscribeChartElementSelection,
    getChartElementSelection,
  )
  /// Bumped on every visual/chart edit: journal edits merge in place, so the
  /// journal size (pendingEdits) alone misses same-target re-edits and the
  /// ribbon echo would go stale.
  const [, setVisualEditTick] = useState(0)
  /// In-session slicers (OOXML slicer part persistence: see the TODO in
  /// panel-models.ts).
  const [slicers, setSlicers] = useState<readonly SlicerUiState[]>([])
  const [watchOpen, setWatchOpen] = useState(false)
  const [watchCells, setWatchCells] = useState<readonly WatchCell[]>([])
  const [calcManual, setCalcManual] = useState(false)
  /// In-session timelines (same session-only model as slicers).
  const [timelines, setTimelines] = useState<readonly TimelineUiState[]>([])
  const closeSaveRef = useRef<(background: boolean) => Promise<void>>(() => Promise.resolve())
  const commitActiveEditor = useCallback(async (): Promise<boolean> => {
    const editor = univerRef.current?.univerAPI.getActiveWorkbook() as
      ActiveCellEditor | null | undefined
    return commitActiveCellEditor(editor).catch(() => false)
  }, [])
  const refreshSelectionFormatRef = useRef<() => void>(() => {})
  const chartEditRef = useRef<(chartPath: string, edit: ChartEditData) => void>(() => {})
  const chartVectorRef = useRef<(chartPath: string, range: string) => Promise<ChartVectorRead>>(
    () => Promise.reject(new Error('Workbook not ready.')),
  )
  const shapeEditRef = useRef<(visualId: string, changes: ShapeEditChanges) => void>(() => {})
  /// A3 editing of an existing pivot: context locked when the dialog opens, used
  /// on Apply.
  const pivotEditContextRef = useRef<PivotEditContext | null>(null)
  const lazyPreviewRef = useRef<{
    sessionId: string
    sheetId: string
    plan: ChangePlan
  } | null>(null)

  /** App-scope state bundle for the extracted plan builders (plan-operations.ts). */
  function planContext(): PlanContext {
    return { adapterRef, univerRef, lazyWorkbookRef, lazyPreviewRef, autoApplySafePlan }
  }

  /** App-scope refs/state bundle for the extracted pivot actions (pivot-actions.ts). */
  function pivotContext(): PivotActionContext {
    return {
      univerRef,
      lazyWorkbookRef,
      pivotEditContextRef,
      slicers,
      setSlicers,
      timelines,
      setTimelines,
      openFieldPicker: (filter, picker) =>
        chrome.openDialog({ kind: 'pivot-field-picker', filter, picker }),
      setMessage,
      setPendingEdits,
    }
  }

  /** App-scope refs/state bundle for the extracted visual-insert actions (visual-actions.ts). */
  function visualContext(): VisualActionContext {
    return {
      adapterRef,
      univerRef,
      lazyWorkbookRef,
      visualDisposablesRef,
      visualInstallTimerRef,
      chartEditRef,
      chartVectorRef,
      shapeEditRef,
      setMessage,
      setRevision,
      setPendingEdits,
      pivotContext,
      queueDemoVisualInstall,
      refreshLazyVisuals,
    }
  }

  /** App-scope refs/state bundle for the extracted data-tool actions (data-tools-actions.ts). */
  function dataToolsContext(): DataToolsContext {
    return {
      univerRef,
      lazyWorkbookRef,
      setMessage,
      setPendingEdits,
      openAdvancedFilter: (columns) => chrome.openDialog({ kind: 'advanced-filter', columns }),
    }
  }

  function pageLayoutContext(): PageLayoutContext {
    return {
      univerRef,
      lazyWorkbookRef,
      setMessage,
      setPendingEdits,
      refreshPageBreakPreview,
      requestVisualInstall: () => {
        const runtime = univerRef.current
        if (!runtime) return
        queueVisualInstall(
          runtime,
          lazyWorkbookRef,
          visualDisposablesRef,
          visualInstallTimerRef,
          chartEditRef,
          chartVectorRef,
          shapeEditRef,
        )
      },
      runOps: runUiOps,
    }
  }

  function csvExportContext(): CsvExportContext {
    return {
      univerRef,
      lazyWorkbookRef,
      setMessage,
    }
  }

  function saveContext(): SaveContext {
    return { univerRef, lazyWorkbookRef, setMessage }
  }

  function visualSyncContext(): VisualSyncContext {
    return {
      adapterRef,
      univerRef,
      lazyWorkbookRef,
      chartSyncRef,
      setMessage,
      refreshLazyVisuals,
      refreshDemoVisuals,
    }
  }

  /** The shell can repeat its queued-open nudge while the renderer starts.
   * Only one picker/open request may own the workbook session at a time. */
  const workbookOpeningRef = useRef(false)

  // The sidecar process died, so every session id this tab holds is unknown
  // to the replacement. Record the crash: the next range read re-opens the
  // workbook through the normal open path and adopts a live session. Only an
  // actual process death reaches here — a session the app closed or swapped
  // on purpose is not a crash and must not re-open anything.
  useEffect(
    () =>
      window.desktopApi?.onSidecarCrashed?.(() => {
        noteSidecarCrash()
      }) ?? (() => undefined),
    [],
  )

  useEffect(() => {
    setVisualSelectionListener({
      select: (visual) =>
        setSelectedVisual((current) => (current?.id === visual.id ? current : visual)),
      deselect: () => setSelectedVisual(null),
    })
    setChartDialogListener((editKey, dialog) => setChartDialog({ kind: dialog, editKey }))
    return () => {
      setVisualSelectionListener(null)
      setChartDialogListener(null)
    }
  }, [])

  // The format pane follows the chart selection; deselecting closes it.
  useEffect(() => {
    if (!selectedVisual) setChartDialog(null)
  }, [selectedVisual])

  /// A citation link in an AI answer ([B12](sheetnav://B12)): jump the grid to
  /// the cited cell or range through the same path the Name Box uses.
  function handleAiCitation(href: string): void {
    const ref = parseSheetNavHref(href)
    if (ref === null) return
    const error = goToReferenceImpl(dataToolsContext(), ref)
    if (error !== null) setMessage(error)
  }

  const handleAiCitationRef = useRef(handleAiCitation)
  handleAiCitationRef.current = handleAiCitation

  /** DSL context the AgentSkill reads/writes through — reuses the exact same
   * preview-then-apply path handlePlan/handleLazyPlan already exercise. */
  /** App-scope refs bundle for the extracted workbook readers (ai/workbook-readers.ts). */
  function readContext(): WorkbookReadContext {
    return { univerRef, lazyWorkbookRef, adapterRef }
  }

  useEffect(() => {
    if (!agentBinding) return
    const openWorkbookFiles = window.desktopApi?.openWorkbookFilesForMerge
    const readAttachment = agentBinding.host?.readAttachment
    agentBinding.register(async () => {
      const { createSheetsAgentSurface, createSheetsSkillDeps } = await import('./ai/app-agent')
      return createSheetsAgentSurface({
        // merge_attached_workbooks: dock attachments open as merge sources.
        ...(openWorkbookFiles
          ? { openForMerge: (files) => openWorkbookFiles.call(window.desktopApi, files) }
          : {}),
        ...(readAttachment
          ? { readAttachment: (request) => readAttachment.call(agentBinding.host, request) }
          : {}),
        ...(agentBinding.openNew ? { openNew: agentBinding.openNew } : {}),
        planContext,
        readers: () => createSheetsSkillDeps(readContext(), planContext(), setMessage),
        selection: () => (aiScopeDismissedRef.current ? null : aiScopeRef.current),
        canStart: () => !editingCellRef.current,
        executorContext: () => {
          const runtime = univerRef.current
          const state = lazyWorkbookRef.current
          const workbook = runtime?.univerAPI.getActiveWorkbook()
          return runtime && state && workbook ? opExecutorContext(runtime, workbook, state) : null
        },
      })
    })
    // Citation links in dock answers select the cited range like the Name Box.
    agentBinding.setNavigator((href) => handleAiCitationRef.current(href))
    return () => {
      agentBinding.setNavigator(null)
      agentBinding.register(null)
    }
    // The controller's mutable workbook/selection state lives in refs. Remounting
    // on every React render would lose a run's frozen selection and receipts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentBinding])

  useEffect(
    () =>
      mountUniverRuntime({
        initialWorkbook,
        univerRef,
        setCalcManual,
        crossHighlightRef,
        setUniverHist,
        handleInspectWorkbook,
        lazyWorkbookRef,
        setMessage,
        setFormatPainterActive,
        chrome,
        statusBarStatsFilterRef,
        statusBarFuncsRef,
        readContext,
        setFindReplaceService,
        setAiSelectionAskAnchor,
        visualViewportKeyRef,
        visualDisposablesRef,
        visualInstallTimerRef,
        chartEditRef,
        chartVectorRef,
        shapeEditRef,
        sparklineDisposablesRef,
        sparklineTimerRef,
        setZoomPercent,
        editingCellRef,
        refreshSelectionFormatRef,
        queueDemoVisualInstall,
        visualSyncContext,
        setNeedsSave,
        queueChartDataSync,
        setPendingEdits,
        pageBreakLayersRef,
        installPageBreakLayers,
        refreshLazyVisuals,
        fullLoadRunning,
        closeSaveRef,
        visualContext,
        selectionDragRef,
        recomputeSheetContent,
      }),
    [setPendingEdits, chrome, initialWorkbook],
  )

  // Canvas render state lives outside React; mirror the toggle into it.
  useEffect(() => {
    crossHighlightRef.current?.setVisible(crossHighlightVisible)
  }, [crossHighlightVisible])
  function applyHandlerDeps(): ApplyHandlerDeps {
    return {
      adapterRef,
      initialWorkbook,
      demoVisualInstallTimerRef,
      lazyWorkbookRef,
      demoVisualDisposablesRef,
      chartEditRef,
      chartVectorRef,
      shapeEditRef,
      univerRef,
      commitActiveEditor,
      lazyPreviewRef,
      queueChartDataSync,
      setRevision,
      setMessage,
      sparklineDisposablesRef,
      sparklineTimerRef,
      setPendingEdits,
      visualContext,
      pivotContext,
      univerHist,
    }
  }
  function queueDemoVisualInstall(runtime: UniverRuntime): void {
    return applyHandlers(applyHandlerDeps()).queueDemoVisualInstall(runtime)
  }
  function queueDemoVisualInstallForActiveSheet(): void {
    return applyHandlers(applyHandlerDeps()).queueDemoVisualInstallForActiveSheet()
  }
  function autoApplySafePlan(plan: ChangePlan): Promise<ApplyOutcome> {
    return applyHandlers(applyHandlerDeps()).autoApplySafePlan(plan)
  }
  function runUiOps(
    ops: readonly WorkbookOperation[],
    successMessage?: string | null,
  ): Promise<ApplyOutcome> {
    return applyHandlers(applyHandlerDeps()).runUiOps(ops, successMessage)
  }
  function opExecutorContext(
    runtime: UniverRuntime,
    workbook: ActiveWorkbook,
    state: LazyWorkbookState,
  ): OpExecutorContext {
    return applyHandlers(applyHandlerDeps()).opExecutorContext(runtime, workbook, state)
  }
  function handleUndo(steps?: number): Promise<boolean> {
    return applyHandlers(applyHandlerDeps()).handleUndo(steps)
  }
  function handleRedo(): Promise<boolean> {
    return applyHandlers(applyHandlerDeps()).handleRedo()
  }

  function disposePageBreakLayers(sheetId: string): void {
    const layers = pageBreakLayersRef.current.get(sheetId) ?? []
    pageBreakLayersRef.current.delete(sheetId)
    for (const layer of layers) {
      try {
        layer.dispose()
      } catch {
        // The float layer already died with a closed workbook.
      }
    }
  }

  /// (Re)installs the overlay for one sheet that has the preview enabled.
  function installPageBreakLayers(sheetId: string): void {
    const runtime = univerRef.current
    const state = lazyWorkbookRef.current
    const worksheet = runtime?.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
    if (!runtime || !state || !worksheet) return
    const breaks = effectivePageBreaks(state, sheetId)
    if (breaks === null) return
    disposePageBreakLayers(sheetId)
    pageBreakIdRef.current += 1
    const fileSheet = state.file.sheets.find((sheet) => sheet.id === sheetId)
    const ops = state.editJournal.structuralOps.get(sheetId) ?? []
    pageBreakLayersRef.current.set(
      sheetId,
      installPageBreakPreview(
        runtime,
        worksheet,
        state.editJournal.pageSetup.get(sheetId) ?? {},
        breaks,
        {
          rows: (fileSheet?.rowCount ?? 0) + netAxisDelta(ops, 'row'),
          columns: (fileSheet?.columnCount ?? 0) + netAxisDelta(ops, 'column'),
        },
        `page-break-${pageBreakIdRef.current}`,
      ),
    )
  }

  function refreshPageBreakPreview(): void {
    for (const sheetId of pageBreakPreviewSheets) installPageBreakLayers(sheetId)
  }

  function togglePageBreakPreview(): void {
    const state = lazyWorkbookRef.current
    const worksheet = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
    const sheetId = worksheet?.getSheetId()
    if (!state || !sheetId) {
      setMessage(t('appPageSetupNeedsFile'))
      return
    }
    if (pageBreakPreviewSheets.has(sheetId)) {
      disposePageBreakLayers(sheetId)
      setPageBreakPreviewSheets((sheets) => {
        const next = new Set(sheets)
        next.delete(sheetId)
        return next
      })
      setMessage(t('appPageBreakPreviewOff'))
      return
    }
    if (effectivePageBreaks(state, sheetId) === null) {
      setMessage(t('appBreaksNeedIndexed'))
      return
    }
    installPageBreakLayers(sheetId)
    setPageBreakPreviewSheets((sheets) => new Set(sheets).add(sheetId))
    setMessage(t('appPageBreakPreviewOn'))
  }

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
      setPendingEdits,
      visualContext,
      dataToolsContext,
      pivotContext,
      handlePageLayoutCommand: (rest) => handlePageLayoutCommandImpl(pageLayoutContext(), rest),
      handleExportPdf: () => handleExportPdfImpl(pageLayoutContext()),
      handlePrint: () => handlePrintImpl(pageLayoutContext()),
      handleExportCsv: (format) => handleExportCsvImpl(csvExportContext(), format),
      // the HTML writer loads on use (docs/spec/conversions.md, Budgets)
      handleExportHtml: async () => {
        // the status shows while the writer loads; handleExportHtml sets it again
        setMessage(t('appHtmlExporting'))
        await (await import('./table-export')).handleExportHtml(csvExportContext())
      },
    }
  }

  const isCellEditing = useCallback((): boolean => {
    const workbook = univerRef.current?.univerAPI.getActiveWorkbook() as
      { isCellEditing?(): boolean } | null | undefined
    return workbook?.isCellEditing?.() === true
  }, [])

  function handleRibbonCommand(command: string): void {
    if (command === 'watch-window') {
      setWatchOpen((open) => !open)
      return
    }
    if (command === 'toggle-page-break-preview') {
      togglePageBreakPreview()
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

  /// Adds every cell of the active selection (capped — a whole-column
  /// selection must not spawn a million watches) that isn't watched yet.
  function addWatchSelection(): void {
    const workbook = univerRef.current?.univerAPI.getActiveWorkbook()
    const worksheet = workbook?.getActiveSheet()
    const selection = workbook?.getActiveRange()?.getRange()
    if (!workbook || !worksheet || !selection) return
    const sheetId = worksheet.getSheetId()
    const seen = new Set(watchCells.map(watchKey))
    const added: WatchCell[] = []
    const CAP = 20
    outer: for (let row = selection.startRow; row <= selection.endRow; row += 1) {
      for (let column = selection.startColumn; column <= selection.endColumn; column += 1) {
        if (added.length >= CAP) break outer
        const cell = { sheetId, row, column }
        if (!seen.has(watchKey(cell))) added.push(cell)
      }
    }
    if (added.length > 0) setWatchCells([...watchCells, ...added])
  }

  function resolveWatch(cell: WatchCell): WatchRowValue | null {
    const workbook = univerRef.current?.univerAPI.getActiveWorkbook()
    const worksheet = workbook?.getSheetBySheetId(cell.sheetId)
    if (!worksheet) return null
    const range = worksheet.getRange(cell.row, cell.column, 1, 1)
    return {
      sheetName: worksheet.getSheetName(),
      value: range.getDisplayValue() ?? '',
      formula: range.getFormula() ?? '',
    }
  }

  function selectionStyle(
    range: NonNullable<ReturnType<ActiveWorkbook['getActiveRange']>>,
  ): IStyleData {
    // Resolves interned style references and merges row/col/sheet styles —
    // raw getCellData().s can be a style-id string with no fields on it.
    return range.getCellStyleData() ?? {}
  }

  function anchorCellValue(): number | string | null {
    try {
      const value = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveRange()?.getValue()
      return typeof value === 'number' || typeof value === 'string' ? value : null
    } catch {
      return null
    }
  }

  /// The text the selection shows, from its top-left 100 × 100 cells at most: the
  /// characters a picked font must load before it applies (fonts.md, Sheets).
  function selectionCellText(): string {
    try {
      const sheet = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
      const range = sheet?.getActiveRange()
      if (!sheet || !range) return ''
      return sheet
        .getRange(
          range.getRow(),
          range.getColumn(),
          Math.min(range.getHeight(), 100),
          Math.min(range.getWidth(), 100),
        )
        .getDisplayValues()
        .flat()
        .join('')
    } catch {
      return ''
    }
  }

  /// Data extent of a sheet, floored by the file's own used range: cells stream
  /// into Univer lazily, so getLastRow/getLastColumn undercount a sheet the user
  /// has not scrolled through yet. The floor comes from the same screen-space
  /// extent the AI's workbook context reports, so the chip's range and the data
  /// area the model is told about survive inserted or deleted rows together.
  function sheetDataExtent(worksheet: UniverWorksheet): DataExtent {
    const state = lazyWorkbookRef.current
    const fileExtent = state ? lazySheetScreenExtent(state, worksheet.getSheetId()) : null
    return {
      lastRow: Math.max(worksheet.getLastRow(), (fileExtent?.rows ?? 0) - 1),
      lastColumn: Math.max(worksheet.getLastColumn(), (fileExtent?.columns ?? 0) - 1),
    }
  }

  /// Nulls the key too, so re-selecting the same range later still re-arms the
  /// chip instead of being mistaken for an unchanged selection.
  function clearAiScope(): void {
    aiScopeKeyRef.current = null
    setAiScope(null)
    setAiScopeDismissed(false)
  }

  /// Keeps the AI composer's scope chip in sync with the grid selection. Only a
  /// multi-cell range becomes a scope; moving to a different range re-arms a
  /// chip the user had dismissed, so a fresh drag means a fresh scope.
  function refreshAiScope(range: NonNullable<ReturnType<ActiveWorkbook['getActiveRange']>>): void {
    const worksheet = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
    const sheetId = worksheet?.getSheetId()
    let bounds: IRange
    try {
      bounds = range.getRange()
    } catch {
      // a disposing workbook or a stale cross-sheet range can race the read
      return
    }
    const multiCell = bounds.endRow > bounds.startRow || bounds.endColumn > bounds.startColumn
    if (!multiCell || !worksheet || !sheetId) {
      clearAiScope()
      return
    }
    let scope: FrozenSelection
    try {
      const extent = sheetDataExtent(worksheet)
      const clamped = clampBoundsToExtent(bounds, extent, {
        rowCount: worksheet.getMaxRows(),
        columnCount: worksheet.getMaxColumns(),
      })
      // Display text, so a date header names itself rather than its serial.
      const columns = columnScopeHeaders(clamped, extent, (column) =>
        String(worksheet.getRange(0, column, 1, 1).getDisplayValue() ?? ''),
      )
      scope = { a1: boundsToA1(clamped), sheetId, ...(columns ? { columns } : {}) }
    } catch {
      // same disposing-workbook race as above, now over the extent/header reads
      return
    }
    // Keyed on the clamped range: two whole-column drags of different heights
    // are the same scope, and re-selecting one must not re-arm a dismissed chip.
    const key = `${sheetId}!${scope.a1}`
    if (aiScopeKeyRef.current === key) return
    aiScopeKeyRef.current = key
    setAiScope(scope)
    setAiScopeDismissed(false)
  }

  refreshSelectionFormatRef.current = () => {
    let range: ReturnType<ActiveWorkbook['getActiveRange']> | undefined
    try {
      range = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveRange()
    } catch {
      // Sheet changes briefly retain the previous sheet's selection. If that
      // row or column is outside the new sheet, Univer rejects the stale
      // range; the next selection event will refresh the ribbon normally.
      return
    }
    if (!range) {
      setSelectionFormat(null)
      setActiveCellA1('')
      clearAiScope()
      return
    }
    setActiveCellA1(`${columnLetter(range.getColumn())}${range.getRow() + 1}`)
    refreshAiScope(range)
    let pattern: string
    try {
      pattern = range.getNumberFormat()
    } catch {
      // A disposing workbook can race the read; keep the last echo.
      return
    }
    const next = toSelectionFormat(selectionStyle(range), pattern, selectionLinkTarget(range))
    setSelectionFormat((previous) => (selectionFormatEquals(previous, next) ? previous : next))
  }

  function selectionLinkTarget(
    range: NonNullable<ReturnType<ActiveWorkbook['getActiveRange']>>,
  ): string | null {
    const state = lazyWorkbookRef.current
    const sheetId = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
    if (!state || !sheetId) return null
    const row = range.getRow()
    const column = range.getColumn()
    const journaled = hyperlinkEditAt(state.editJournal, sheetId, row, column)
    if (journaled !== undefined) return journaled
    return state.hyperlinkTargets.get(sheetId)?.get(`${row}:${column}`) ?? null
  }
  function lazyWorkbookOpenerDeps(): LazyWorkbookOpenerDeps {
    return {
      commitActiveEditor,
      setWorkbookFile,
      univerRef,
      lazyWorkbookRef,
      demoVisualInstallTimerRef,
      demoVisualDisposablesRef,
      pageBreakLayersRef,
      disposePageBreakLayers,
      setPageBreakPreviewSheets,
      readContext,
      planContext,
      setMessage,
      handleRibbonCommand,
      setRevision,
      lazyPreviewRef,
      setPendingEdits,
      setSlicers,
      setTimelines,
      chrome,
      visualDisposablesRef,
      visualInstallTimerRef,
      chartEditRef,
      chartVectorRef,
      shapeEditRef,
    }
  }
  function openLazyWorkbook(
    opened: WorkbookFile,
    opts?: { onInitialRangeLoaded?: () => void },
  ): Promise<boolean> {
    return lazyWorkbookOpener(lazyWorkbookOpenerDeps()).openLazyWorkbook(opened, opts)
  }

  // A workbook loaded into an already-mounted view (the prewarmed spare) can
  // leave document focus on a node Univer no longer reads keys from; hand it
  // back to the cell editor unless chrome (AI composer, dialogs) holds it.
  function focusSheetGrid(): void {
    const runtime = univerRef.current
    if (!runtime || !document.hasFocus()) return
    const active = document.activeElement
    const chromeHoldsFocus =
      active !== null &&
      active !== document.body &&
      active.isConnected &&
      !active.closest('#univer-container')
    if (chromeHoldsFocus) return
    runtime.univer.__getInjector().get(ILayoutService).focus()
  }

  async function handleInspectWorkbook(): Promise<void> {
    if (workbookOpeningRef.current) return
    workbookOpeningRef.current = true
    setOpeningWorkbook(true)
    const finishOpening = (): void => {
      workbookOpeningRef.current = false
      setOpeningWorkbook(false)
      focusSheetGrid()
    }
    try {
      if (!window.desktopApi) {
        throw new Error(t('appBridgeUnavailable'))
      }
      const selected = await window.desktopApi.selectWorkbook()
      if (!selected) {
        setMessage(t('appOpenCanceled'))
        finishOpening()
        return
      }
      if (!(await openLazyWorkbook(selected, { onInitialRangeLoaded: finishOpening }))) {
        finishOpening()
        setMessage(t('appOpenFailed'))
        return
      }
      // A new workbook is blank (unsavedNew): nothing to save until its first edit, so
      // Save stays disabled (docs/spec/shell.md, Quick access); an opened file is saved.
      setNeedsSave(false)
      setMessage(t('appOpened', { name: selected.name }))
      // a CSV larger than a sheet: say what was left out, as Excel does
      if (selected.truncatedRows || selected.truncatedColumns) showToast(t('appCsvCut'), 'error')
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : t('appOpenFailed'))
      finishOpening()
    }
  }

  /// Save and Save As belong to the shell, which asks this editor for the
  /// bytes (closeSaveRef) and writes them.
  function handleSave(mode: 'save' | 'save-as'): void {
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-request', { detail: { saveAs: mode === 'save-as' } }),
    )
  }
  closeSaveRef.current = async (background) => {
    const web = (
      window as Window & {
        gladofficeWeb?: {
          runSave<T>(run: () => Promise<T>): Promise<T>
          useOriginalBytes(): void
        }
      }
    ).gladofficeWeb
    if (!web || !(await commitActiveEditor())) {
      window.desktopApi?.reportCloseSaveResult?.(false)
      return
    }
    const result = await web.runSave(() => handleSaveImpl(saveContext(), background))
    if (result === 'unchanged') web.useOriginalBytes()
    window.desktopApi?.reportCloseSaveResult?.(result !== 'failed')
  }
  function sortColumnOptions(): { label: string; colIndex: number }[] {
    const range = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveRange()
    if (!range) return []
    const start = range.getColumn()
    const width = Math.min(range.getWidth(), 26)
    return Array.from({ length: width }, (_, offset) => ({
      label: t('appColumnLabel', { col: columnLabel(start + offset) }),
      colIndex: start + offset,
    }))
  }

  /// Re-renders the floating visuals after a journal mutation (edits and
  /// their undo/redo closures share it).
  function refreshLazyVisuals(state: LazyWorkbookState): void {
    const runtime = univerRef.current
    if (!runtime || lazyWorkbookRef.current !== state) return
    setPendingEdits(journalSize(state.editJournal))
    setVisualEditTick((tick) => tick + 1)
    queueVisualInstall(
      runtime,
      lazyWorkbookRef,
      visualDisposablesRef,
      visualInstallTimerRef,
      chartEditRef,
      chartVectorRef,
      shapeEditRef,
    )
  }

  function refreshDemoVisuals(): void {
    if (lazyWorkbookRef.current) return
    setVisualEditTick((tick) => tick + 1)
    queueDemoVisualInstallForActiveSheet()
  }

  const chartSyncRef = useRef<{
    timer: ReturnType<typeof setTimeout> | null
    dirty: Map<string, CellBounds>
    pending: Map<string, CellBounds>
  }>({ timer: null, dirty: new Map(), pending: new Map() })

  function queueChartDataSync(sheetId: string, bounds: CellBounds): void {
    queueChartDataSyncImpl(visualSyncContext(), sheetId, bounds)
  }

  chartEditRef.current = (editKey, edit) => applyChartEditImpl(visualSyncContext(), editKey, edit)
  chartVectorRef.current = (editKey, rangeText) =>
    readChartVectorImpl(visualSyncContext(), editKey, rangeText)
  shapeEditRef.current = (visualId, changes) =>
    applyShapeEditImpl(visualSyncContext(), visualId, changes)

  // Ribbon echo of the selected chart; a live lookup so deletion, file
  // switches, and pending type edits reflect without extra bookkeeping.
  const selectedChart = (() => {
    if (!selectedVisual || selectedVisual.kind !== 'chart') return null
    const state = lazyWorkbookRef.current
    const live: WorkbookVisualObject | undefined = state
      ? [...state.file.visuals, ...state.editJournal.visualAdds].find(
          (candidate) => candidate.id === selectedVisual.id,
        )
      : (adapterRef.current.findVisual(selectedVisual.id) ?? undefined)
    if (!live?.chart || (state && state.editJournal.visualEdits.get(live.id)?.remove)) return null
    const pending =
      state && live.chartPath ? state.editJournal.chartEdits.get(live.chartPath) : undefined
    const currentChart = pending ? applyChartStateEdit(live.chart, pending) : live.chart
    const convertible = convertibleType(live.chart)
    const currentType = pending?.chartType ?? convertible
    const isPie =
      currentType !== null
        ? currentType === 'pie' || currentType === 'doughnut'
        : live.chart.chartTypes.some((type) => type.includes('pie') || type.includes('doughnut'))
    return {
      title: pending?.title ?? live.chart.title,
      convertible,
      currentType,
      canEdit: !state || live.chartPath !== undefined || live.id.startsWith('added-'),
      isPie,
      hasAxes: currentType !== null && !isPie,
      // A pending conversion always lands on a labelable family.
      canLabel: pending?.chartType !== undefined || chartSupportsDataLabels(live.chart.chartTypes),
      seriesCount: currentChart.series.length,
      categoryCount: currentChart.series[0]?.categories.length ?? 0,
      series: currentChart.series,
      legend: pending?.legend ?? live.chart.legend,
      axisTitles: { ...live.chart.axisTitles, ...pending?.axisTitles },
      dataLabels: pending?.dataLabels ?? live.chart.dataLabels,
      grouping: pending?.grouping ?? live.chart.grouping,
    }
  })()

  const activePageLayout = (() => {
    const worksheet = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
    const journalState = worksheet
      ? (lazyWorkbookRef.current?.editJournal.pageSetup.get(worksheet.getSheetId()) ?? {})
      : {}
    return {
      ...journalState,
      showGridlines:
        journalState.showGridlines ?? (worksheet ? !worksheet.hasHiddenGridLines() : true),
      showHeadings:
        journalState.showHeadings ??
        (worksheet
          ? worksheet.getSheet().getConfig().rowHeader.hidden !== BooleanNumber.TRUE
          : true),
      pageBreakPreview: worksheet ? pageBreakPreviewSheets.has(worksheet.getSheetId()) : false,
    }
  })()

  // Chart panels resolve their chart live (pending edits applied), so every
  // control reflects the state the next save would write.
  const chartDialogTarget = (() => {
    if (!chartDialog) return null
    const state = lazyWorkbookRef.current
    const live: WorkbookVisualObject | undefined = state
      ? [...state.file.visuals, ...state.editJournal.visualAdds].find(
          (candidate) =>
            candidate.chartPath === chartDialog.editKey || candidate.id === chartDialog.editKey,
        )
      : (adapterRef.current.findVisual(chartDialog.editKey) ?? undefined)
    // A visual pending removal must not keep a live panel producing edits.
    if (!live?.chart || (state && state.editJournal.visualEdits.get(live.id)?.remove)) return null
    const pending =
      state && live.chartPath ? state.editJournal.chartEdits.get(live.chartPath) : undefined
    return {
      visualId: live.id,
      chart: applyChartStateEdit(live.chart, pending),
      supported: chartSupportsSeriesReplace(live.chart.chartTypes),
    }
  })()

  // gladoffice CLI (`open --range`, `selection`): the shell evaluates this hook
  useEffect(() => {
    ;(window as unknown as Record<string, unknown>).__gladofficeControl = (req: ControlRequest) =>
      handleSheetsControl(
        req,
        univerRef.current?.univerAPI.getActiveWorkbook(),
        lazyWorkbookRef.current !== null,
      )
  })

  const aiScopeChip = resolveScopeChip(undefined, aiScope, aiScopeDismissed)
  /// Ribbon AI entries and Translate send a trusted preset in the shell agent dock;
  /// the selection Ask sends the typed instruction there, with the selected range.
  const launchAi = (options: { presetId?: string; instruction?: string } = {}): void => {
    void agentBinding
      ?.launch({
        ...options,
        selection: aiScopeDismissedRef.current ? null : aiScopeRef.current,
      })
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)))
  }
  const runAiPreset = (presetId: string): void => launchAi({ presetId })
  const askAi = (instruction: string): void => launchAi({ instruction })

  // What the Svelte chrome echoes, rebuilt on every render and published after it.
  const snapshot: ChromeSnapshot = {
    openingWorkbook,
    statusMessage: openingWorkbook ? t('appOpeningWorkbook') : message,
    selectionFormat,
    formatPainterActive,
    sheetHasContent,
    zoomPercent,
    statusBarFuncs,
    canSave: needsSave,
    canSaveAs: workbookFile !== null,
    canUndo: univerHist.canUndo || (!lazyWorkbookRef.current && adapterRef.current.canUndo),
    canRedo: univerHist.canRedo,
    selectedChart,
    sheetProtected: sheetProtectionEcho(),
    workbookProtected: workbookProtectionEcho(),
    formulaBarVisible,
    crossHighlightVisible,
    pageLayout: activePageLayout,
    calcManual,
    activeCellA1,
    selectionInPivot: isSelectionInPivotImpl(pivotContext()),
    findReplace: findReplaceService,
    chartPanel:
      chartDialog && chartDialogTarget
        ? {
            kind: chartDialog.kind,
            chart: chartDialogTarget.chart,
            element:
              chartElement?.visualId === chartDialogTarget.visualId ? chartElement.element : null,
            supported: chartDialogTarget.supported,
          }
        : null,
    slicers,
    timelines,
    watchCells: watchOpen ? watchCells : null,
  }
  const actions: ChromeActions = createChromeActions({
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
  })
  useLayoutEffect(() => {
    chrome.actions = actions
    chrome.publish(snapshot)
  })

  return aiSelectionAskAnchor && aiScopeChip.range ? (
    <Suspense fallback={null}>
      <AiSelectionAsk
        anchor={aiSelectionAskAnchor}
        range={aiScopeChip.range}
        onDismiss={() => setAiSelectionAskAnchor(null)}
        onSend={askAi}
      />
    </Suspense>
  ) : null
  function namesProtectionDeps(): NamesProtectionDeps {
    return { univerRef, lazyWorkbookRef, setMessage, setPendingEdits }
  }
  function definedNameRows(): {
    names: DefinedNameRow[]
    sheets: { id: string; name: string }[]
    activeSheetId: string | null
  } {
    return namesProtection(namesProtectionDeps()).definedNameRows()
  }
  function handleDefinedNameAction(action: DefinedNameAction): string | null {
    return namesProtection(namesProtectionDeps()).handleDefinedNameAction(action)
  }
  function sheetProtectionEcho(): boolean | null {
    return namesProtection(namesProtectionDeps()).sheetProtectionEcho()
  }
  function workbookProtectionEcho(): boolean | null {
    return namesProtection(namesProtectionDeps()).workbookProtectionEcho()
  }
  function protectedRangesSnapshot(): {
    ranges: readonly { name: string; sqref: string; hasPassword: boolean }[]
    error: string | null
  } {
    return namesProtection(namesProtectionDeps()).protectedRangesSnapshot()
  }
  function applyProtectedRanges(ranges: readonly { name: string; sqref: string }[]): string | null {
    return namesProtection(namesProtectionDeps()).applyProtectedRanges(ranges)
  }
}
