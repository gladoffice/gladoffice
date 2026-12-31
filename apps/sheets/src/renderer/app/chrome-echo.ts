// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject } from 'react'
import type { LazyWorkbookState, UniverRuntime, UniverWorksheet } from '../univer-state'
import { BooleanNumber } from '@univerjs/core'
import {
  applyChartStateEdit,
  chartSupportsDataLabels,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { seriesReplaceable } from '@gladoffice/sheets-core/chart-series'
import type { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import type { WorkbookVisualObject } from '../../shared/desktop-api'
import type { ChartDialogKind } from '../WorkbookVisuals'
import { convertibleType } from '../visual-state'

interface SelectedChartEchoDeps {
  readonly selectedVisual: WorkbookVisualObject | null
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly adapterRef: RefObject<InMemoryWorkbookAdapter>
}

// Ribbon echo of the selected chart; a live lookup so deletion, file
// switches, and pending type edits reflect without extra bookkeeping.
export function selectedChartEcho(deps: SelectedChartEchoDeps) {
  const { selectedVisual, lazyWorkbookRef, adapterRef } = deps
  return (() => {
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
    const currentChart = applyChartStateEdit(live.chart, pending)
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
      seriesFixed: !seriesReplaceable(currentChart),
      seriesCount: currentChart.series.length,
      categoryCount: currentChart.series[0]?.categories.length ?? 0,
      series: currentChart.series,
      legend: pending?.legend ?? live.chart.legend,
      axisTitles: { ...live.chart.axisTitles, ...pending?.axisTitles },
      dataLabels: pending?.dataLabels ?? live.chart.dataLabels,
      grouping: pending?.grouping ?? live.chart.grouping,
    }
  })()
}

export function sheetView(sheet: UniverWorksheet | undefined) {
  return {
    showGridlines: !sheet?.hasHiddenGridLines(),
    showHeadings: sheet?.getSheet().getConfig().rowHeader.hidden !== BooleanNumber.TRUE,
  }
}

interface ActivePageLayoutEchoDeps {
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly printLayout?: typeof import('../print-settings').default | undefined
  readonly pageBreakPreviewSheets: ReadonlySet<string>
}

export function activePageLayoutEcho(deps: ActivePageLayoutEchoDeps) {
  const sheet = deps.univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
  const id = sheet?.getSheetId()
  return {
    ...(id && deps.printLayout?.(deps.lazyWorkbookRef.current, id)),
    ...sheetView(sheet),
    pageBreakPreview: !!id && deps.pageBreakPreviewSheets.has(id),
  }
}

type ChartDialog = { kind: ChartDialogKind; editKey: string } | null

/** The open chart panel once `visual` is selected: the format pane goes to the chart pressed. */
export function dialogOfSelection(
  open: ChartDialog,
  visual: Pick<WorkbookVisualObject, 'id' | 'kind' | 'chartPath'> | null,
): ChartDialog {
  if (!open || !visual) return null
  if (open.kind !== 'format') return open
  return visual.kind === 'chart' ? { ...open, editKey: visual.chartPath ?? visual.id } : null
}

interface ChartDialogTargetEchoDeps {
  readonly chartDialog: ChartDialog
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly adapterRef: RefObject<InMemoryWorkbookAdapter>
}

// Chart panels resolve their chart live (pending edits applied), so every
// control reflects the state the next save would write.
export function chartDialogTargetEcho(deps: ChartDialogTargetEchoDeps) {
  const { chartDialog, lazyWorkbookRef, adapterRef } = deps
  return (() => {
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
    const chart = applyChartStateEdit(live.chart, pending)
    return { visualId: live.id, chart, supported: seriesReplaceable(chart) }
  })()
}
