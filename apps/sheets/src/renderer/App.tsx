// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { SheetsAgentBinding } from './ai/shared-agent-binding'
import { columnLetter, queueVisualInstall, noteSidecarCrash } from './univer-sync'
import {
  commitActiveCellEditor,
  type ActiveCellEditor,
  type ActiveWorkbook,
  type LazyWorkbookState,
  type UniverRuntime,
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

import { type ICellData, type IStyleData } from '@univerjs/core'
import { IFindReplaceService } from '@univerjs/find-replace'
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
import { type CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import { loadCrossHighlightPreference, type CrossHighlightHandle } from './cross-highlight'
import type { ApplyOutcome, ChangePlan } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { FrozenSelection } from './ai/tools'
import { parseSheetNavHref } from './ai/sheet-nav'
import { resolveScopeChip } from './ai/selection-scope'
import { type Point, type SelectionAskAnchor } from './ai/selection-ask'
import type { WorkbookFile, WorkbookVisualObject } from '../shared/desktop-api'
import { initialSnapshot } from './app-constants'
import type { WorkbookReadContext } from './ai/workbook-readers'
import {
  isSelectionInPivot as isSelectionInPivotImpl,
  type PivotActionContext,
  type PivotEditContext,
} from './pivot-actions'
import { type VisualActionContext } from './visual-actions'
import { goToReference as goToReferenceImpl, type DataToolsContext } from './data-tools-actions'
import {
  readStatusBarFuncs,
  toggleStatusBarFunc,
  writeStatusBarFuncs,
  type StatusBarFunc,
  type StatusBarStatsFilter,
} from './status-bar-stats'
import { type PageLayoutContext } from './page-layout-actions'
import { type CsvExportContext } from './csv-export'
import { handleSave as handleSaveImpl, type SaveContext } from './save-actions'
import {
  applyChartEdit as applyChartEditImpl,
  applyShapeEdit as applyShapeEditImpl,
  queueChartDataSync as queueChartDataSyncImpl,
  readChartVector as readChartVectorImpl,
  type VisualSyncContext,
} from './visual-edit-sync'

import { journalSize } from './edit-journal'
import { getLang, t } from './i18n/locale'
import { selectionFormatEquals, toSelectionFormat, type SelectionFormat } from './selection-format'
import type { SlicerUiState, TimelineUiState } from './panel-models'
import { type WatchCell, type WatchRowValue } from './watch-cells'
import type { DefinedNameAction, DefinedNameRow } from './dialog-models'
import type {
  ChartDialogKind,
  ChartEditData,
  ChartVectorRead,
  ShapeEditChanges,
} from './WorkbookVisuals'
import {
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
import { selectionHelpers, type SelectionHelpersDeps } from './app/selection-helpers'
import { pageBreakPreview, type PageBreakPreviewDeps } from './app/page-break-preview'
import { selectedChartEcho, activePageLayoutEcho, chartDialogTargetEcho } from './app/chrome-echo'
import { registerSheetsAgent } from './app/agent-binding'
import { ribbonDispatch, type RibbonDispatchDeps } from './app/ribbon-dispatch'
import { inspectWorkbook, type InspectWorkbookDeps } from './app/inspect-workbook'
import { listenSaveComplete, listenSaving } from './app/save-status'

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
  useEffect(() => listenSaveComplete({ setNeedsSave, setMessage }), [])
  useEffect(() => listenSaving({ setMessage }), [])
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

  useEffect(
    () =>
      registerSheetsAgent({
        agentBinding,
        planContext,
        readContext,
        setMessage,
        aiScopeDismissedRef,
        aiScopeRef,
        editingCellRef,
        univerRef,
        lazyWorkbookRef,
        opExecutorContext,
        handleAiCitationRef,
      }),
    // The controller's mutable workbook/selection state lives in refs. Remounting
    // on every React render would lose a run's frozen selection and receipts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agentBinding],
  )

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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the mount effect runs once per workbook: the deps object is read when the original closure read it (docs/spec/architecture.md, Dependency rules)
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
  function pageBreakPreviewDeps(): PageBreakPreviewDeps {
    return {
      pageBreakLayersRef,
      univerRef,
      lazyWorkbookRef,
      pageBreakIdRef,
      pageBreakPreviewSheets,
      setMessage,
      setPageBreakPreviewSheets,
    }
  }
  function disposePageBreakLayers(sheetId: string): void {
    return pageBreakPreview(pageBreakPreviewDeps()).disposePageBreakLayers(sheetId)
  }
  function installPageBreakLayers(sheetId: string): void {
    return pageBreakPreview(pageBreakPreviewDeps()).installPageBreakLayers(sheetId)
  }
  function refreshPageBreakPreview(): void {
    return pageBreakPreview(pageBreakPreviewDeps()).refreshPageBreakPreview()
  }
  function togglePageBreakPreview(): void {
    return pageBreakPreview(pageBreakPreviewDeps()).togglePageBreakPreview()
  }
  function ribbonDispatchDeps(): RibbonDispatchDeps {
    return {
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
      togglePageBreakPreview,
      crossHighlightVisible,
      setCrossHighlightVisible,
      formulaBarVisible,
      setFormulaBarVisible,
    }
  }

  const isCellEditing = useCallback((): boolean => {
    const workbook = univerRef.current?.univerAPI.getActiveWorkbook() as
      { isCellEditing?(): boolean } | null | undefined
    return workbook?.isCellEditing?.() === true
  }, [])
  function handleRibbonCommand(command: string): void {
    return ribbonDispatch(ribbonDispatchDeps()).handleRibbonCommand(command)
  }
  function selectionHelpersDeps(): SelectionHelpersDeps {
    return {
      univerRef,
      watchCells,
      setWatchCells,
      lazyWorkbookRef,
      aiScopeKeyRef,
      setAiScope,
      setAiScopeDismissed,
    }
  }
  function addWatchSelection(): void {
    return selectionHelpers(selectionHelpersDeps()).addWatchSelection()
  }
  function resolveWatch(cell: WatchCell): WatchRowValue | null {
    return selectionHelpers(selectionHelpersDeps()).resolveWatch(cell)
  }
  function selectionStyle(
    range: NonNullable<ReturnType<ActiveWorkbook['getActiveRange']>>,
  ): IStyleData {
    return selectionHelpers(selectionHelpersDeps()).selectionStyle(range)
  }
  function anchorCellValue(): number | string | null {
    return selectionHelpers(selectionHelpersDeps()).anchorCellValue()
  }
  function selectionCellText(): string {
    return selectionHelpers(selectionHelpersDeps()).selectionCellText()
  }
  function clearAiScope(): void {
    return selectionHelpers(selectionHelpersDeps()).clearAiScope()
  }
  function refreshAiScope(range: NonNullable<ReturnType<ActiveWorkbook['getActiveRange']>>): void {
    return selectionHelpers(selectionHelpersDeps()).refreshAiScope(range)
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
    return selectionHelpers(selectionHelpersDeps()).selectionLinkTarget(range)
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
  function inspectWorkbookDeps(): InspectWorkbookDeps {
    return {
      univerRef,
      workbookOpeningRef,
      setOpeningWorkbook,
      setMessage,
      openLazyWorkbook,
      setNeedsSave,
    }
  }
  function handleInspectWorkbook(): Promise<void> {
    return inspectWorkbook(inspectWorkbookDeps()).handleInspectWorkbook()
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
  const selectedChart = selectedChartEcho({ selectedVisual, lazyWorkbookRef, adapterRef })
  const activePageLayout = activePageLayoutEcho({
    univerRef,
    lazyWorkbookRef,
    pageBreakPreviewSheets,
  })
  const chartDialogTarget = chartDialogTargetEcho({ chartDialog, lazyWorkbookRef, adapterRef })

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
