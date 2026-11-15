// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** What the App mount effect hands mountUniverRuntime (univer-mount.ts). */
import type { RefObject, Dispatch, SetStateAction } from 'react'
import type { WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { UniverRuntime, LazyWorkbookState } from '../univer-state'
import type { SheetsChrome } from '../../chrome/store.svelte'
import type { IFindReplaceService } from '@univerjs/find-replace'
import type { CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { CrossHighlightHandle } from '../cross-highlight'
import type { SelectionAskAnchor, Point } from '../ai/selection-ask'
import type { WorkbookReadContext } from '../ai/workbook-readers'
import type { VisualActionContext } from '../visual-actions'
import type { StatusBarStatsFilter, StatusBarFunc } from '../status-bar-stats'
import type { VisualSyncContext } from '../visual-edit-sync'
import type { ChartEditData, ChartVectorRead, ShapeEditChanges } from '../WorkbookVisuals'

export interface UniverMountDeps {
  readonly initialWorkbook: WorkbookSnapshot
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly setCalcManual: Dispatch<SetStateAction<boolean>>
  readonly crossHighlightRef: RefObject<CrossHighlightHandle | null>
  readonly setUniverHist: Dispatch<SetStateAction<{ canUndo: boolean; canRedo: boolean }>>
  readonly handleInspectWorkbook: () => Promise<void>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly setFormatPainterActive: Dispatch<SetStateAction<boolean>>
  readonly chrome: SheetsChrome
  readonly statusBarStatsFilterRef: RefObject<StatusBarStatsFilter | null>
  readonly statusBarFuncsRef: RefObject<readonly StatusBarFunc[]>
  readonly readContext: () => WorkbookReadContext
  readonly setFindReplaceService: Dispatch<SetStateAction<IFindReplaceService | null>>
  readonly setAiSelectionAskAnchor: Dispatch<SetStateAction<SelectionAskAnchor | null>>
  readonly visualViewportKeyRef: RefObject<string>
  readonly visualDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly visualInstallTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
  readonly chartEditRef: RefObject<(chartPath: string, edit: ChartEditData) => void>
  readonly chartVectorRef: RefObject<(chartPath: string, range: string) => Promise<ChartVectorRead>>
  readonly shapeEditRef: RefObject<(visualId: string, changes: ShapeEditChanges) => void>
  readonly sparklineDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly sparklineTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
  readonly setZoomPercent: Dispatch<SetStateAction<number>>
  readonly editingCellRef: RefObject<boolean>
  readonly refreshSelectionFormatRef: RefObject<() => void>
  readonly queueDemoVisualInstall: (runtime: UniverRuntime) => void
  readonly visualSyncContext: () => VisualSyncContext
  readonly setNeedsSave: Dispatch<SetStateAction<boolean>>
  readonly queueChartDataSync: (sheetId: string, bounds: CellBounds) => void
  readonly setPendingEdits: (count: number) => void
  readonly pageBreakLayersRef: RefObject<Map<string, { dispose(): void }[]>>
  readonly installPageBreakLayers: (sheetId: string) => void
  readonly refreshLazyVisuals: (state: LazyWorkbookState) => void
  readonly fullLoadRunning: RefObject<boolean>
  readonly closeSaveRef: RefObject<(background: boolean) => Promise<void>>
  readonly visualContext: () => VisualActionContext
  readonly selectionDragRef: RefObject<{
    start: Point
    initialRangeKey: string | null
    dragged: boolean
    selectionChanged: boolean
  } | null>
  readonly recomputeSheetContent: () => void
}
