// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** What the App mount effect hands mountUniverRuntime (univer-mount.ts). */
import type { RefObject, Dispatch, SetStateAction } from 'react'
import type { WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { UniverRuntime, LazyWorkbookState } from '../univer-state'
import type { IFindReplaceService } from '@univerjs/find-replace'
import type { CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { CrossHighlightHandle } from '../cross-highlight'
import type { SelectionAskAnchor, Point } from '../ai/selection-ask'
import type { PivotActionContext } from '../pivot-actions'
import type { VisualActionContext } from '../visual-actions'
import type { StatusBarStatsFilter, StatusBarFunc } from '../status-bar-stats'
import type { VisualSyncContext } from '../visual-edit-sync'
import type { LazyWorkbookOpenerDeps } from './open-lazy-workbook'

/** The refs and callbacks shared with the lazy-workbook opener take its field types. */
export interface UniverMountDeps extends Pick<
  LazyWorkbookOpenerDeps,
  | 'univerRef'
  | 'lazyWorkbookRef'
  | 'pageBreakLayersRef'
  | 'readContext'
  | 'setMessage'
  | 'setPendingEdits'
  | 'chrome'
  | 'visualDisposablesRef'
  | 'visualInstallTimerRef'
  | 'chartEditRef'
  | 'chartVectorRef'
  | 'shapeEditRef'
> {
  readonly initialWorkbook: WorkbookSnapshot
  readonly setCalcManual: Dispatch<SetStateAction<boolean>>
  readonly crossHighlightRef: RefObject<CrossHighlightHandle | null>
  readonly setUniverHist: Dispatch<SetStateAction<{ canUndo: boolean; canRedo: boolean }>>
  readonly handleInspectWorkbook: () => Promise<void>
  readonly setFormatPainterActive: Dispatch<SetStateAction<boolean>>
  readonly statusBarStatsFilterRef: RefObject<StatusBarStatsFilter | null>
  readonly statusBarFuncsRef: RefObject<readonly StatusBarFunc[]>
  readonly setFindReplaceService: Dispatch<SetStateAction<IFindReplaceService | null>>
  readonly setAiSelectionAskAnchor: Dispatch<SetStateAction<SelectionAskAnchor | null>>
  readonly visualViewportKeyRef: RefObject<string>
  readonly sparklineDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly sparklineTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
  readonly setZoomPercent: Dispatch<SetStateAction<number>>
  readonly editingCellRef: RefObject<boolean>
  readonly refreshSelectionFormatRef: RefObject<() => void>
  readonly queueDemoVisualInstall: (runtime: UniverRuntime) => void
  readonly visualSyncContext: () => VisualSyncContext
  readonly setNeedsSave: Dispatch<SetStateAction<boolean>>
  readonly queueChartDataSync: (sheetId: string, bounds: CellBounds) => void
  readonly installPageBreakLayers: (sheetId: string) => void
  readonly refreshLazyVisuals: (state: LazyWorkbookState) => void
  readonly closeSaveRef: RefObject<(background: boolean) => Promise<void>>
  readonly visualContext: () => VisualActionContext
  readonly pivotContext: () => PivotActionContext
  readonly selectionDragRef: RefObject<{
    start: Point
    initialRangeKey: string | null
    dragged: boolean
    selectionChanged: boolean
  } | null>
}
