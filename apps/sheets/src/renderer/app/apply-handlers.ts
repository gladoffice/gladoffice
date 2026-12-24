// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import type { WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import {
  resolveRenderedSheetId,
  disposeVisuals,
  loadSnapshotIntoUniver,
  syncUniver,
  applyFormatPatchToRange,
  lazyWorkbookCellReader,
} from '../univer-sync'
import {
  type UniverRuntime,
  journalSuppression,
  type LazyWorkbookState,
  type ActiveWorkbook,
} from '../univer-state'
import type { OpExecutorContext } from '../op-executor'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import type { ChangePlan, ApplyOutcome } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { EMPTY_CHART_EDITS } from '../app-constants'
import type { PivotActionContext } from '../pivot-actions'
import type { VisualActionContext } from '../visual-actions'
import { t } from '../i18n/locale'
import { planStillMatches } from '../lazy-plan'
import type { ChartEditData, ChartVectorRead, ShapeEditChanges } from '../WorkbookVisuals'
import { isVisualDragActive } from '../visual-state'
import { loadedWorkbookVisuals, loadWorkbookVisuals } from '../visuals-loader'

export interface ApplyHandlerDeps {
  readonly adapterRef: RefObject<InMemoryWorkbookAdapter>
  readonly initialWorkbook: WorkbookSnapshot
  readonly demoVisualInstallTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly demoVisualDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly chartEditRef: RefObject<(chartPath: string, edit: ChartEditData) => void>
  readonly chartVectorRef: RefObject<(chartPath: string, range: string) => Promise<ChartVectorRead>>
  readonly shapeEditRef: RefObject<(visualId: string, changes: ShapeEditChanges) => void>
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly commitActiveEditor: () => Promise<boolean>
  readonly lazyPreviewRef: RefObject<{
    sessionId: string
    sheetId: string
    plan: ChangePlan
  } | null>
  readonly queueChartDataSync: (sheetId: string, bounds: CellBounds) => void
  readonly setRevision: Dispatch<SetStateAction<number>>
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly sparklineDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly sparklineTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
  readonly setPendingEdits: (count: number, place: string) => void
  readonly visualContext: () => VisualActionContext
  readonly pivotContext: () => PivotActionContext
  readonly univerHist: { canUndo: boolean; canRedo: boolean }
}

/// Plan application, demo-workbook visual installs and Undo/Redo for the App
/// controller, which delegates here with the values it reads at call time.
export function applyHandlers(deps: ApplyHandlerDeps) {
  const {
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
  } = deps
  /// AI edits on imported workbooks preview against the live sheet, then
  /// apply through Univer commands so they enter the edit journal exactly
  /// like manual edits (and save with ⌘S).

  /// A generated workbook shouldn't keep the pristine default sheet: when an
  /// AI plan adds its own sheet(s) and never touches the first sheet, drop the empty
  /// leftover so the first sheet the user sees is the generated one.
  /// Returns the post-prune revision, or null when nothing was pruned.
  function pruneEmptyDefaultSheet(plan: ChangePlan): number | null {
    const addedSheet = plan.structuralChanges.some((change) => change.op.op === 'add_sheet')
    if (!addedSheet) return null
    const snapshot = adapterRef.current.getSnapshot()
    if (snapshot.sheets.length < 2) return null
    const defaultSheet = snapshot.sheets.find((sheet) => sheet.id === 'sheet-1')
    if (!defaultSheet || defaultSheet.name !== initialWorkbook.sheets[0]!.name) return null
    if (Object.keys(defaultSheet.cells).length > 0) return null
    if ((defaultSheet.visuals?.length ?? 0) > 0) return null
    const touched =
      plan.cellChanges.some((change) => change.sheetId === 'sheet-1') ||
      plan.formatChanges.some((change) => change.sheetId === 'sheet-1') ||
      plan.sheetRenames.some((rename) => rename.sheetId === 'sheet-1') ||
      plan.structuralChanges.some(
        (change) => 'sheetId' in change.op && change.op.sheetId === 'sheet-1',
      )
    if (touched) return null
    try {
      const prunePlan = adapterRef.current.plan({
        dslVersion: 1,
        transactionId: `prune-default-sheet-${crypto.randomUUID()}`,
        baseRevision: snapshot.revision,
        summary: 'Remove the empty default sheet',
        operations: [{ op: 'delete_sheet', sheetId: 'sheet-1' }],
      })
      return adapterRef.current.apply(prunePlan).revision
    } catch {
      // Best-effort cleanup: keep the empty sheet if the delete is rejected.
      return null
    }
  }

  /// Demo-mode counterpart of queueVisualInstall: charts live in the adapter
  /// snapshot, so every grid rebuild (Apply/undo) and sheet switch re-installs
  /// them from there.
  function queueDemoVisualInstall(runtime: UniverRuntime): void {
    if (demoVisualInstallTimerRef.current) clearTimeout(demoVisualInstallTimerRef.current)
    demoVisualInstallTimerRef.current = setTimeout(function install() {
      demoVisualInstallTimerRef.current = null
      if (lazyWorkbookRef.current) return
      // Fire-time rendered sheet — an enqueue-time snapshot can go stale
      // while the timer pends and would leave stale floats painted.
      const sheetId = resolveRenderedSheetId(runtime)
      if (!sheetId) return
      if (isVisualDragActive()) {
        demoVisualInstallTimerRef.current = setTimeout(install, 100)
        return
      }
      disposeVisuals(demoVisualDisposablesRef.current)
      demoVisualDisposablesRef.current = []
      const visuals = adapterRef.current
        .getSnapshot()
        .sheets.flatMap((sheet) => sheet.visuals ?? [])
      if (visuals.length === 0) return
      // their code loads with the first visual (editors.md, Sheets chrome, First open)
      const module = loadedWorkbookVisuals()
      if (!module) {
        void loadWorkbookVisuals().then(
          () => queueDemoVisualInstall(runtime),
          (error: unknown) => console.warn('Sheets: the workbook visuals did not load', error),
        )
        return
      }
      demoVisualDisposablesRef.current = module.installWorkbookVisuals(
        runtime,
        { sessionId: 'demo-workbook', visuals },
        sheetId,
        {
          edits: EMPTY_CHART_EDITS,
          onEdit: (editKey, edit) => chartEditRef.current(editKey, edit),
          readVector: (editKey, range) => chartVectorRef.current(editKey, range),
        },
        { onEdit: (visualId, changes) => shapeEditRef.current(visualId, changes) },
      )
    }, 100)
  }

  function queueDemoVisualInstallForActiveSheet(): void {
    const runtime = univerRef.current
    if (runtime) queueDemoVisualInstall(runtime)
  }

  /**
   * Auto-apply a just-proposed plan without the manual Apply click.
   *
   * All plans (content, format, and structural) commit immediately for a
   * smoother, Google-Sheets-like flow — AI edits share the ribbon's command
   * channel + edit journal, so undo (⌘Z / inline button) covers everything.
   *
   * The CAS/planStillMatches guards inside plan()/handleLazyApply are preserved
   * — auto-apply never bypasses the "workbook changed since preview" check.
   * When apply fails, the preview card stays up as a manual fallback.
   */
  async function autoApplySafePlan(plan: ChangePlan): Promise<ApplyOutcome> {
    if (!(await commitActiveEditor())) {
      return { ok: false, reason: t('appApplyTxFailed') }
    }
    const state = lazyWorkbookRef.current
    if (state) {
      // Lazy path reads lazyPreviewRef (a ref, already set by the caller) —
      // safe to invoke synchronously right after propose.
      const apply = handleLazyApply(state).then((outcome) => {
        if (!outcome.ok) {
          // No manual-apply entry point: the failure reason is already in the
          // chat/status bar, and the preview card just collapses.
          lazyPreviewRef.current = null
        }
        return outcome
      })
      return apply
    }
    // Non-lazy path: apply the passed plan directly (the caller's state is async, so we
    // cannot rely on the preview state within the same tick).
    try {
      const receipt = adapterRef.current.apply(plan)
      const prunedRevision = pruneEmptyDefaultSheet(plan)
      // Row/column shifts and new sheets can't be patched cell-by-cell into
      // the existing Univer grid — rebuild the demo workbook from the snapshot.
      if (plan.structuralChanges.length > 0 || prunedRevision !== null) {
        loadSnapshotIntoUniver(
          univerRef.current,
          adapterRef.current.getSnapshot(),
          'new-workbook',
          'Untitled',
        )
        queueDemoVisualInstallForActiveSheet()
      } else {
        // Keep these programmatic writes off Univer's undo stack entirely:
        // on blank workbooks the adapter owns AI-revision history (plans are
        // built and validated against its snapshot), so undo must go through
        // adapter.undo() as one step. A Univer-level undo item would revert
        // the grid but leave the adapter unreverted — the next apply's
        // full-snapshot syncUniver would then resurrect the undone content.
        journalSuppression.active = true
        try {
          syncUniver(univerRef.current, adapterRef.current.getSnapshot())
          const workbook = univerRef.current?.univerAPI.getActiveWorkbook()
          for (const formatChange of plan.formatChanges) {
            const worksheet = workbook?.getSheetBySheetId(formatChange.sheetId)
            if (worksheet)
              applyFormatPatchToRange(worksheet.getRange(formatChange.range), formatChange.format)
          }
        } finally {
          journalSuppression.active = false
        }
        // The CommandExecuted chart↔data sync listener is gated on
        // journalSuppression, so re-queue the sync for the cells this plan
        // actually changed.
        const chartSyncBounds = new Map<string, CellBounds>()
        for (const change of plan.cellChanges) {
          const cell = parseAddress(change.address)
          const bounds = chartSyncBounds.get(change.sheetId)
          if (bounds) {
            bounds.startRow = Math.min(bounds.startRow, cell.row)
            bounds.endRow = Math.max(bounds.endRow, cell.row)
            bounds.startColumn = Math.min(bounds.startColumn, cell.column)
            bounds.endColumn = Math.max(bounds.endColumn, cell.column)
          } else {
            chartSyncBounds.set(change.sheetId, {
              startRow: cell.row,
              endRow: cell.row,
              startColumn: cell.column,
              endColumn: cell.column,
            })
          }
        }
        for (const [sheetId, bounds] of chartSyncBounds) queueChartDataSync(sheetId, bounds)
      }
      const revision = prunedRevision ?? receipt.revision
      setRevision(revision)
      setMessage(t('appAppliedRevision', { revision }))
      return Promise.resolve({ ok: true })
    } catch (error: unknown) {
      // Fall back to leaving the preview up so the user can Apply manually.
      const reason = error instanceof Error ? error.message : t('appApplyTxFailed')
      setMessage(reason)
      return Promise.resolve({ ok: false, reason })
    }
  }

  async function handleLazyApply(state: LazyWorkbookState): Promise<ApplyOutcome> {
    const stored = lazyPreviewRef.current
    const runtime = univerRef.current
    if (!stored || !runtime) return { ok: false, reason: t('appApplyTxFailed') }
    if (stored.sessionId !== state.file.sessionId) {
      lazyPreviewRef.current = null
      setMessage(t('appPreviewOtherWorkbook'))
      return { ok: false, reason: t('appPreviewOtherWorkbook') }
    }
    const workbook = runtime.univerAPI.getActiveWorkbook()
    const worksheet = workbook?.getSheetBySheetId(stored.sheetId)
    if (!workbook || !worksheet) {
      lazyPreviewRef.current = null
      setMessage(t('appPreviewSheetGone'))
      return { ok: false, reason: t('appPreviewSheetGone') }
    }
    let verified: ApplyOutcome | null = null
    const { applyChangePlan } = await import('../op-executor')
    const outcome = await applyChangePlan(
      stored.plan,
      opExecutorContext(runtime, workbook, state),
      {
        verifyBeforeApply: () => {
          if (lazyPreviewRef.current !== stored || lazyWorkbookRef.current !== state) {
            verified = { ok: false, reason: t('appApplyTxFailed') }
            return verified
          }
          // The reader throws when a planned sheet no longer exists — treat that as
          // drift too (the plan can no longer apply as previewed).
          let stillMatches: boolean
          try {
            stillMatches = planStillMatches(stored.plan, lazyWorkbookCellReader(workbook))
          } catch {
            stillMatches = false
          }
          if (stillMatches) return null
          const reason = t('appWorkbookChangedSincePreview')
          setMessage(reason)
          verified = { ok: false, reason }
          return verified
        },
      },
    )
    if (outcome.ok) {
      lazyPreviewRef.current = null
    } else if (outcome !== verified && outcome.reason) {
      setMessage(outcome.reason)
    }
    return outcome
  }

  /** Ribbon/dialog edits run the same executor as AI proposals (op-executor.ts). */
  async function runUiOps(
    ops: readonly WorkbookOperation[],
    successMessage?: string | null,
  ): Promise<ApplyOutcome> {
    const runtime = univerRef.current
    const state = lazyWorkbookRef.current
    const workbook = runtime?.univerAPI.getActiveWorkbook()
    if (!runtime || !state || !workbook) {
      return Promise.resolve({ ok: false, reason: t('appNoWorkbookOpen') })
    }
    let plan: ChangePlan
    let executor: typeof import('../op-executor')
    try {
      executor = await import('../op-executor')
      plan = executor.planFromOps(ops, workbook, 'ribbon')
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : t('appApplyTxFailed')
      setMessage(reason)
      return Promise.resolve({ ok: false, reason })
    }
    return executor.applyChangePlan(plan, opExecutorContext(runtime, workbook, state), {
      userFacing: true,
      ...(successMessage === undefined ? {} : { successMessage }),
      // The apply queues behind in-flight applies; the file may be closed or
      // replaced meanwhile — drop the click silently rather than mutate the
      // wrong workbook.
      verifyBeforeApply: () =>
        lazyWorkbookRef.current !== state ||
        univerRef.current !== runtime ||
        runtime.univerAPI.getActiveWorkbook()?.getId() !== workbook.getId()
          ? { ok: false, reason: t('appApplyTxFailed') }
          : null,
    })
  }

  /** App-scope refs/state bundle for the extracted op executors (op-executor.ts). */
  function opExecutorContext(
    runtime: UniverRuntime,
    workbook: ActiveWorkbook,
    state: LazyWorkbookState,
  ): OpExecutorContext {
    return {
      runtime,
      workbook,
      state,
      lazyWorkbookRef,
      sparklineDisposablesRef,
      sparklineTimerRef,
      shapeEditRef,
      chartEditRef,
      setMessage,
      setPendingEdits,
      visualContext,
      pivotContext,
      queueChartDataSync,
    }
  }

  /// QAT Undo, also the workspace control's (EditorHandle.undo): true when a step was undone.
  async function handleUndo(steps?: number): Promise<boolean> {
    const count =
      typeof steps === 'number' && Number.isFinite(steps) ? Math.max(1, Math.floor(steps)) : 1
    // Mirror ⌘Z: interactive grid edits live on Univer's undo stack even in a
    // blank in-memory workbook, so drain that stack first; the adapter's
    // revision history (AI plan applies) is the fallback once it is empty.
    if (lazyWorkbookRef.current || univerHist.canUndo) {
      const api = univerRef.current?.univerAPI
      if (!api) return false
      let undone = false
      for (let step = 0; step < count; step += 1) undone = (await api.undo()) || undone
      return undone
    }
    try {
      let receipt = adapterRef.current.undo()
      for (let step = 1; step < count; step += 1) receipt = adapterRef.current.undo()
      // Rebuild instead of patching: undo can remove cells and reverse
      // structural changes, neither of which syncUniver can express.
      loadSnapshotIntoUniver(
        univerRef.current,
        adapterRef.current.getSnapshot(),
        'new-workbook',
        'Untitled',
      )
      queueDemoVisualInstallForActiveSheet()
      setRevision(receipt.revision)
      setMessage(t('appUndoCommitted', { revision: receipt.revision }))
      return true
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : t('appUndoFailed'))
      return false
    }
  }

  /// QAT Redo: workbook history via Univer, same path as the app menu's ⇧⌘Z
  /// (the demo adapter has no redo, matching the menu's behavior).
  async function handleRedo(): Promise<boolean> {
    return (await univerRef.current?.univerAPI.redo()) === true
  }
  return {
    pruneEmptyDefaultSheet,
    queueDemoVisualInstall,
    queueDemoVisualInstallForActiveSheet,
    autoApplySafePlan,
    handleLazyApply,
    runUiOps,
    opExecutorContext,
    handleUndo,
    handleRedo,
  }
}
