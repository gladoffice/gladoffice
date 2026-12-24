// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The op executor's context, per-batch scratch and options (op-executor.ts). */
import type { IUndoRedoItem } from '@univerjs/core'
import type { CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { StructuralChange, ApplyOutcome } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { PivotActionContext } from '../pivot-actions'
import type {
  UniverRuntime,
  ActiveWorkbook,
  LazyWorkbookState,
  UniverWorksheet,
} from '../univer-state'
import type { VisualActionContext } from '../visual-actions'
import type { ShapeEditChanges, ChartEditData } from '../WorkbookVisuals'

export type PlannedOp = StructuralChange['op']

export interface LoadedImage {
  dataUrl: string
  mediaType: string
  width: number
  height: number
  /** the picture's file name, when it came from a file */
  name?: string
}

/** App-scope refs/state the executors need; built fresh per apply by App. */
export interface OpExecutorContext {
  runtime: UniverRuntime
  workbook: ActiveWorkbook
  state: LazyWorkbookState
  lazyWorkbookRef: { current: LazyWorkbookState | null }
  sparklineDisposablesRef: { current: { dispose(): void }[] }
  sparklineTimerRef: { current: ReturnType<typeof setTimeout> | null }
  shapeEditRef: { current: (visualId: string, changes: ShapeEditChanges) => void }
  chartEditRef: { current: (chartPath: string, edit: ChartEditData) => void }
  setMessage: (message: string) => void
  setPendingEdits: (count: number, place: string) => void
  visualContext: () => VisualActionContext
  pivotContext: () => PivotActionContext
  queueChartDataSync: (sheetId: string, bounds: CellBounds) => void
}

/** Per-batch scratch shared by the op executors. */
export interface OpRun {
  readonly ctx: OpExecutorContext
  readonly workbook: ActiveWorkbook
  readonly sheetById: (id: string) => UniverWorksheet
  readonly plannedOps: readonly PlannedOp[]
  /// Previewed after-values of the batch's single-cell changes, keyed
  /// "sheetId:row:column" — a fill source may be one of them.
  readonly plannedCellContents: ReadonlyMap<
    string,
    { value: string | number | boolean | null; formula: string | null }
  >
  readonly imageData: ReadonlyMap<string, LoadedImage>
  readonly notices: string[]
  /// Called only AFTER a mutation actually committed (end of each op, plus the
  /// intermediate commit points of multi-step handlers): a throw before any
  /// call really is "unchanged".
  readonly markApplied: () => void
  readonly userFacing: boolean
  readonly assertCurrent: () => void
  /** A part an op makes after a wait: `apply` changes the workbook before it returns. */
  readonly write: (apply: () => void) => void
  /** Runs `write` as the agent's own unless the user changed the workbook meanwhile: then false. */
  readonly ifAlone: (write: () => void) => boolean
}

export interface ApplyPlanOptions {
  /** Shared agent only: its run's gate (agent-rpc.md, Places); `landed` takes the undo step. */
  agentGuard?: {
    assertCurrent(): void
    commit(write: () => void): void
    ifAlone(write: () => void): boolean
    landed(step: IUndoRedoItem | null): void
  }

  /** Runs after the async prechecks and right before the first mutation; a
   * non-null outcome aborts with that outcome untouched. */
  verifyBeforeApply?: () => ApplyOutcome | null
  /** Status-bar text on success; null keeps the status bar as is. */
  successMessage?: string | null
  /** Ribbon/dialog caller: gate refusals show their localized string instead
   * of the model-facing reason. */
  userFacing?: boolean
  /** add_image bytes the caller already holds (run attachments), by op path */
  images?: ReadonlyMap<string, LoadedImage>
}
