// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject } from 'react'
import type { LazyWorkbookState, UniverRuntime } from '../univer-state'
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
      seriesFixed: !seriesReplaceable(live.chart.chartTypes),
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

interface ActivePageLayoutEchoDeps {
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly pageBreakPreviewSheets: ReadonlySet<string>
}

export function activePageLayoutEcho(deps: ActivePageLayoutEchoDeps) {
  const { univerRef, lazyWorkbookRef, pageBreakPreviewSheets } = deps
  return (() => {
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
}

interface ChartDialogTargetEchoDeps {
  readonly chartDialog: { kind: ChartDialogKind; editKey: string } | null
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
    return {
      visualId: live.id,
      chart: applyChartStateEdit(live.chart, pending),
      supported: seriesReplaceable(live.chart.chartTypes),
    }
  })()
}
