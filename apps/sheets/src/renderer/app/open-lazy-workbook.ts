// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Dispatch, SetStateAction, RefObject } from 'react'
import {
  applyRowProperties,
  clearLazyState,
  disposeVisuals,
  recalcOverBudgetAtOpen,
  sheetOutline,
  loadWorkbookSkeleton,
  applyWorkbookNotes,
  applyDefinedNames,
  queueVisualInstall,
  loadVisibleRange,
  preloadEntireWorkbook,
  activateFormulaClosure,
} from '../univer-sync'
import type { LazyWorkbookState, UniverRuntime } from '../univer-state'
import type { PlanContext } from '../plan-operations'
import { dropLoadArtifacts } from '../load-undo-artifacts'
import type { SheetsChrome } from '../../chrome/store.svelte'
import { loadedFindService } from '../find-loader'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { withDefaultBarLabels } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { ChangePlan } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { WorkbookFile } from '../../shared/desktop-api'
import { FORMULA_MODE_MAX_CELLS } from '../app-constants'
import type { WorkbookReadContext } from '../ai/workbook-readers'
import { applyShowFormulasView } from '../formula-view'
import { createEditJournal } from '../edit-journal'
import { t } from '../i18n/locale'
import { readTables } from '../table-references'
import { resetCalculationMode } from '../calc-options'
import type { SlicerUiState, TimelineUiState } from '../panel-models'
import type { ChartEditData, ChartVectorRead, ShapeEditChanges } from '../WorkbookVisuals'
import type { pendingEditsReporter } from './save-status'

export interface LazyWorkbookOpenerDeps {
  readonly commitActiveEditor: () => Promise<boolean>
  readonly setWorkbookFile: Dispatch<SetStateAction<WorkbookFile | null>>
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly demoVisualInstallTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
  readonly demoVisualDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly pageBreakLayersRef: RefObject<Map<string, { dispose(): void }[]>>
  readonly disposePageBreakLayers: (sheetId: string) => void
  readonly setPageBreakPreviewSheets: Dispatch<SetStateAction<ReadonlySet<string>>>
  readonly readContext: () => WorkbookReadContext
  readonly planContext: () => PlanContext
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly handleRibbonCommand: (command: string) => void
  readonly setRevision: Dispatch<SetStateAction<number>>
  readonly lazyPreviewRef: RefObject<{
    sessionId: string
    sheetId: string
    plan: ChangePlan
  } | null>
  readonly setPendingEdits: ReturnType<typeof pendingEditsReporter>
  readonly setSlicers: Dispatch<SetStateAction<readonly SlicerUiState[]>>
  readonly setTimelines: Dispatch<SetStateAction<readonly TimelineUiState[]>>
  readonly chrome: SheetsChrome
  readonly visualDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly visualInstallTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
  readonly chartEditRef: RefObject<(chartPath: string, edit: ChartEditData) => void>
  readonly chartVectorRef: RefObject<(chartPath: string, range: string) => Promise<ChartVectorRead>>
  readonly shapeEditRef: RefObject<(visualId: string, changes: ShapeEditChanges) => void>
}

/// Opens a streamed workbook into the running Univer instance (the App controller
/// delegates here with the values it reads at call time).
export function lazyWorkbookOpener(deps: LazyWorkbookOpenerDeps) {
  const {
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
  } = deps
  async function openLazyWorkbook(
    opened: WorkbookFile,
    opts?: { onInitialRangeLoaded?: () => void },
  ): Promise<boolean> {
    if (!(await commitActiveEditor())) return false
    const selected: WorkbookFile = {
      ...opened,
      visuals: opened.visuals.map((visual) =>
        visual.kind === 'chart' && visual.chart !== undefined
          ? { ...visual, chart: withDefaultBarLabels(visual.chart) }
          : visual,
      ),
    }
    const gridCellCount = selected.sheets.reduce(
      (sum, sheet) => sum + sheet.rowCount * sheet.columnCount,
      0,
    )
    setWorkbookFile(selected)
    // Calculation mode is workbook state: the next file starts automatic,
    // in the engine and in the menu alike.
    resetCalculationMode(univerRef.current)
    const previous = lazyWorkbookRef.current
    if (previous) {
      clearLazyState(previous)
      void window.desktopApi.closeWorkbook(previous.file.sessionId).catch(() => undefined)
    }
    if (demoVisualInstallTimerRef.current) {
      clearTimeout(demoVisualInstallTimerRef.current)
      demoVisualInstallTimerRef.current = null
    }
    disposeVisuals(demoVisualDisposablesRef.current)
    demoVisualDisposablesRef.current = []
    // The preview's float layers belong to the closed workbook's sheets.
    for (const sheetId of [...pageBreakLayersRef.current.keys()]) disposePageBreakLayers(sheetId)
    setPageBreakPreviewSheets(new Set())
    const editJournal = createEditJournal()
    const state: LazyWorkbookState = {
      file: selected,
      generation: Date.now(),
      loadedRanges: new Map(),
      loadingKeys: new Map(),
      retryTimers: new Map(),
      appliedMerges: new Map(),
      appliedRowKeys: new Map(),
      measuredWrapRows: new Map(),
      rowColStyleKeys: new Map(),
      sheetProtections: new Map(),
      sheetPageBreaks: new Map(),
      sheetFilePageSetups: new Map(),
      sheetProtectedRanges: new Map(),
      uninstalledDefinedNames: new Set(),
      appliedCfSheets: new Map(),
      appliedFilterSheets: new Set(),
      appliedDvSheets: new Set(),
      decorationsPendingSheets: new Set(),
      hyperlinkTargets: editJournal.fileLinks,
      frozenStripKeys: new Map(),
      filterOrigins: new Map(),
      restoredFilterSpans: new Map(),
      showFormulaSheets: new Set(
        selected.sheets.filter((sheet) => sheet.showFormulas).map((sheet) => sheet.id),
      ),
      formulaMode: gridCellCount <= FORMULA_MODE_MAX_CELLS,
      editJournal,
      flags: { preloadComplete: false, preloadRunning: false },
      closure: { status: 'idle', pinned: new Map() },
      formulaText: new Map(),
      arrayFormulas: new Map(),
      cachedFormulaValues: new Map(),
      pivotDefinitions: new Map(),
      sheetCopyProblems: new Map(),
      hiddenFileRows: new Map(),
      hiddenRowsCoveredThrough: new Map(),
      outline: new Map(),
      recalc: {
        timer: null,
        generation: 0,
        failures: 0,
        engineOverBudget: recalcOverBudgetAtOpen(selected.fileBytes, gridCellCount),
        formulaCells: new Map(),
        overlay: new Map(),
        follow: new Map(),
        running: false,
        lastRunAt: 0,
      },
    }
    // Column outline levels arrive with the sheet metadata; seed them now.
    for (const sheet of selected.sheets) {
      for (const columnWidth of sheet.columnWidths) {
        if (columnWidth.outlineLevel === undefined && !columnWidth.collapsed) continue
        const cols = sheetOutline(state, sheet.id).cols
        const endColumn = Math.min(columnWidth.endColumn, sheet.columnCount - 1)
        for (let column = columnWidth.startColumn; column <= endColumn; column += 1) {
          cols.set(column, {
            level: columnWidth.outlineLevel ?? 0,
            collapsed: columnWidth.collapsed ?? false,
          })
        }
      }
    }
    lazyWorkbookRef.current = state
    // Pivot definitions load eagerly so refresh (a synchronous apply step)
    // never waits on IPC. Best effort: a failed parse just disables refresh.
    for (const sheet of selected.sheets) {
      for (const pivot of sheet.pivotTables) {
        if (pivot.cachePath === null) continue
        void window.desktopApi
          .readPivotDefinition({
            sessionId: selected.sessionId,
            path: pivot.path,
            cachePath: pivot.cachePath,
          })
          .then((definition) => {
            if (lazyWorkbookRef.current === state) {
              state.pivotDefinitions.set(pivot.path, definition)
              pivot.name = definition.name
            }
          })
          .catch(() => undefined)
      }
    }
    // Dev-only diagnosis hooks: e2e drivers dump journal state and dispatch
    // Univer commands (drag interactions are hard to synthesize over CDP).
    if (import.meta.env.DEV) {
      ;(window as unknown as Record<string, unknown>).__journal = state.editJournal
      ;(window as unknown as Record<string, unknown>).__lazyState = state
      ;(window as unknown as Record<string, unknown>).__univerRuntime = univerRef.current
      ;(window as unknown as Record<string, unknown>).__univerAPI = univerRef.current?.univerAPI
      // Drivers exercise the AI tool layer (get_workbook_context /
      // aggregate_range / propose_operations) without an LLM in the loop.
      ;(window as unknown as Record<string, unknown>).__workbookSkill = async () => {
        const [{ createWorkbookSkill }, { createSheetsSkillDeps }] = await Promise.all([
          import('../ai/workbook-skill'),
          import('../ai/app-agent'),
        ])
        return createWorkbookSkill(createSheetsSkillDeps(readContext(), planContext(), setMessage))
      }
      // Ribbon commands by wire name, so UI-path drivers need no DOM clicks.
      ;(window as unknown as Record<string, unknown>).__ribbonCommand = handleRibbonCommand
    }
    // Built-app e2e hook, off by default: the preload exposes
    // __gladofficeDebugHooks only when GLADOFFICE_DEBUG_HOOKS=1 (scroll/freeze
    // drivers read Univer's render state through the Facade).
    if ((window as unknown as Record<string, unknown>).__gladofficeDebugHooks === true) {
      ;(window as unknown as Record<string, unknown>).__gladofficeDebug = {
        univerAPI: univerRef.current?.univerAPI,
        // once Find has loaded (find-loader.ts)
        get findReplaceService() {
          return univerRef.current ? loadedFindService(univerRef.current) : undefined
        },
      }
    }
    setRevision(0)
    lazyPreviewRef.current = null
    setPendingEdits(0, null)
    // Slicers/timelines belong to the previous workbook's session only;
    // switching files invalidates them.
    setSlicers([])
    setTimelines([])
    if (chrome.dialog?.kind === 'pivot-field-picker') chrome.closeDialog()
    disposeVisuals(visualDisposablesRef.current)
    loadWorkbookSkeleton(univerRef.current, selected)
    applyWorkbookNotes(univerRef.current, selected)
    const runtime = univerRef.current
    if (runtime) {
      readTables(runtime, state)
      // One column carries the row settings without preloading the empty rectangle. A file opens
      // without them rather than not at all.
      for (const { id, rowCount, gridRows } of selected.sheets) {
        if (!gridRows) continue
        const rows = await window.desktopApi
          .readWorkbookRange({
            sessionId: selected.sessionId,
            sheetId: id,
            range: { startRow: rowCount, endRow: gridRows - 1, startColumn: 0, endColumn: 0 },
          })
          .then((read) => read.rows)
          .catch(() => [])
        if (lazyWorkbookRef.current !== state) return false
        const sheet = runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId(id)!
        applyRowProperties(runtime, sheet, state, id, rows)
      }
    }
    applyDefinedNames(runtime, selected, state)
    if (runtime) {
      // goes on without a frame too: a hidden page, or a background tab in Firefox, draws none
      void nextPaint().then(() => {
        const workbook = runtime.univerAPI.getActiveWorkbook()
        if (!workbook) {
          opts?.onInitialRangeLoaded?.()
          return
        }
        // Register existing file tables so Univer renders filter dropdowns
        // and banding. This is visual-only (the journal is empty for file
        // tables), so failures are swallowed — the data is still usable.
        const tableInstalls: Promise<unknown>[] = []
        for (const sheet of selected.sheets) {
          if (sheet.tables.length === 0) continue
          const ws = workbook.getSheetBySheetId(sheet.id)
          if (!ws) continue
          for (let index = 0; index < sheet.tables.length; index += 1) {
            const table = sheet.tables[index]!
            // Univer's table header is not optional yet: registering a
            // headerless table injects synthesized "Column N" labels over the
            // first data row, so skip it (banding still paints).
            if (table.headerRowCount === 0) continue
            const tableId = `file-table-${sheet.id}-${index}`
            const tableName = `Table${index + 1}_${sheet.id.slice(0, 6)}`
            try {
              // File column names must reach Univer, or empty header cells
              // fall back to its locale template ("Column 1" with a space)
              // where Excel shows the table part's names ("Column1").
              const columnOptions = table.columns?.length
                ? {
                    columns: table.columns.map((name, columnIndex) => ({
                      id: `${tableId}-col-${columnIndex}`,
                      displayName: name,
                    })),
                  }
                : undefined
              const added = ws.addTable(
                tableName,
                table.range,
                tableId,
                columnOptions as never,
              ) as unknown
              // Univer paints its own lavender default table theme over the
              // cells; file tables carry Excel's real banding in the cell
              // fills (applyTableBanding), so mute the theme to plain.
              tableInstalls.push(
                Promise.resolve(added)
                  .then(() =>
                    (
                      ws as unknown as {
                        addTableTheme(id: string, theme: { name: string }): unknown
                      }
                    ).addTableTheme(tableId, { name: `plain-${tableId}` }),
                  )
                  // Theme muting is cosmetic; the table itself is registered.
                  .catch(() => undefined),
              )
            } catch {
              // Best-effort: skip if Univer rejects (e.g. overlapping ranges)
            }
          }
        }
        // The load-time decoration's undo entries (table/note/name installs)
        // are load artifacts, not edits. Table registration is async and pushes
        // its undo entries only when its command settles, so drop them after
        // every install.
        void Promise.allSettled(tableInstalls).then(() => {
          if (lazyWorkbookRef.current !== state) return
          dropLoadArtifacts(runtime, workbook.getId())
        })
        const worksheet = workbook.getActiveSheet()
        if (!worksheet) {
          opts?.onInitialRangeLoaded?.()
          return
        }
        // apply the opening sheet's formula view (sheetView/@showFormulas)
        applyShowFormulasView(runtime, state, worksheet.getSheetId())
        queueVisualInstall(
          runtime,
          lazyWorkbookRef,
          visualDisposablesRef,
          visualInstallTimerRef,
          chartEditRef,
          chartVectorRef,
          shapeEditRef,
        )
        // A fresh open starts at the first sheet's origin.
        try {
          worksheet.scrollToCell(0, 0)
        } catch {
          // A workbook opened during startup (the shell's queued-open nudge)
          // can land before Univer's Rendered lifecycle registers the scroll
          // render controller, and the facade then throws a redi
          // QuantityCheckError. The fresh view is already at the origin, so
          // skipping the reset is harmless.
        }
        // the scroll above may have asked for these cells already
        void loadVisibleRange(runtime, lazyWorkbookRef, worksheet, setMessage, undefined, true)
          .then(
            () => opts?.onInitialRangeLoaded?.(),
            (error: unknown) => {
              setMessage(error instanceof Error ? error.message : t('appLoadRangeFailed'))
              opts?.onInitialRangeLoaded?.()
            },
          )
          // best effort, as the pivots above: without it the save still refuses
          .then(() => window.desktopApi.readSheetCopyProblems?.(selected.sessionId))
          .then((problems) =>
            problems?.forEach((problem, id) => state.sheetCopyProblems?.set(id, problem)),
          )
          .catch(() => undefined)
        if (state.formulaMode) {
          void preloadEntireWorkbook(runtime, lazyWorkbookRef, setMessage)
        } else {
          // Deferred so first paint and initial streaming win the sidecar.
          setTimeout(() => {
            void activateFormulaClosure(runtime, lazyWorkbookRef, setMessage)
          }, 1500)
        }
      })
    } else {
      opts?.onInitialRangeLoaded?.()
    }
    return true
  }
  return { openLazyWorkbook }
}
