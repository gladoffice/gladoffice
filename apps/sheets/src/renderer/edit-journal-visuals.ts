// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The edit journal's charts, tables, pivots, sparklines and visuals (edit-journal.ts).
import {
  type WorkbookChartEdit,
  type WorkbookPivotAdd,
  type WorkbookTableAdd,
  type WorkbookVisualAdd,
  type WorkbookVisualEdit,
  type WorkbookVisualObject,
} from '../shared/desktop-api'
import { ADDABLE_SHAPE_TYPES } from '@gladoffice/xlsx-gateway/shared/shape-types'
import { dropsStatistics } from '@gladoffice/xlsx-gateway/glad/chart-statistics'
import { seriesPlot } from '@gladoffice/xlsx-gateway/glad/chart-values'
import { type EditJournal, isSheetRemoved } from './edit-journal'

export function recordChartEdit(
  journal: EditJournal,
  chartPath: string,
  edit: Omit<WorkbookChartEdit, 'chartPath'>,
): void {
  let previous = journal.chartEdits.get(chartPath)
  if (edit.seriesSet && previous) {
    // A full series replacement invalidates any earlier per-index series
    // edits and per-series colors — their indices refer to dropped series.
    const {
      series: _series,
      seriesColors: _colors,
      pointColors: _points,
      pointExplosions: _explosions,
      ...rest
    } = previous
    previous = rest
  }
  // the writer refuses them on such a kind, and with them the whole save
  if (previous && dropsStatistics(edit)) {
    const { trendlines: _trendlines, errorBars: _errorBars, ...rest } = previous
    previous = rest
  }
  journal.chartEdits.set(chartPath, {
    ...previous,
    ...edit,
    ...(previous?.seriesColors || edit.seriesColors
      ? { seriesColors: { ...previous?.seriesColors, ...edit.seriesColors } }
      : {}),
    ...(previous?.pointColors || edit.pointColors
      ? { pointColors: mergePointColorEdits(previous?.pointColors, edit.pointColors) }
      : {}),
    ...(previous?.pointExplosions || edit.pointExplosions
      ? { pointExplosions: { ...previous?.pointExplosions, ...edit.pointExplosions } }
      : {}),
    ...(previous?.axisTitles || edit.axisTitles
      ? { axisTitles: { ...previous?.axisTitles, ...edit.axisTitles } }
      : {}),
    ...(previous?.valueAxis || edit.valueAxis
      ? { valueAxis: { ...previous?.valueAxis, ...edit.valueAxis } }
      : {}),
    ...(previous?.seriesAxis || edit.seriesAxis
      ? { seriesAxis: { ...previous?.seriesAxis, ...edit.seriesAxis } }
      : {}),
    ...(previous?.trendlines || edit.trendlines
      ? { trendlines: { ...previous?.trendlines, ...edit.trendlines } }
      : {}),
    ...(previous?.errorBars || edit.errorBars
      ? { errorBars: { ...previous?.errorBars, ...edit.errorBars } }
      : {}),
    ...(previous?.series || edit.series
      ? { series: mergeSeriesEdits(previous?.series, edit.series) }
      : {}),
  })
}

/// Point-color edits merge per series, then per point index.
function mergePointColorEdits(
  previous: WorkbookChartEdit['pointColors'],
  next: WorkbookChartEdit['pointColors'],
): NonNullable<WorkbookChartEdit['pointColors']> {
  const merged: Record<string, Record<string, string>> = { ...previous }
  for (const [seriesKey, points] of Object.entries(next ?? {})) {
    merged[seriesKey] = { ...merged[seriesKey], ...points }
  }
  return merged
}

/// Successive edits to one series merge field-by-field, keyed by index.
function mergeSeriesEdits(
  previous: WorkbookChartEdit['series'],
  next: WorkbookChartEdit['series'],
): NonNullable<WorkbookChartEdit['series']> {
  const byIndex = new Map<number, NonNullable<WorkbookChartEdit['series']>[number]>()
  for (const entry of [...(previous ?? []), ...(next ?? [])]) {
    // new values say anew which of them are blank
    const blanks = entry.values ? { blanks: entry.blanks } : {}
    byIndex.set(entry.index, { ...byIndex.get(entry.index), ...entry, ...blanks })
  }
  return [...byIndex.values()]
}

export function recordTableAdd(journal: EditJournal, table: WorkbookTableAdd): void {
  journal.tableAdds.push(table)
}

/// Updates the stored area and optionally columnNames of a session-added table.
/// Returns false when no matching table is found (fail-closed: caller should throw).
export function updateTableAdd(
  journal: EditJournal,
  sheetId: string,
  name: string,
  patch: {
    area?: { startRow: number; startColumn: number; endRow: number; endColumn: number }
    columnNames?: readonly string[]
  },
): boolean {
  const index = journal.tableAdds.findIndex(
    (t) => t.sheetId === sheetId && t.name.toLowerCase() === name.toLowerCase(),
  )
  if (index < 0) return false
  const existing = journal.tableAdds[index]!
  ;(journal.tableAdds as WorkbookTableAdd[])[index] = {
    ...existing,
    ...(patch.area !== undefined ? { area: patch.area } : {}),
    ...(patch.columnNames !== undefined ? { columnNames: [...patch.columnNames] } : {}),
  }
  return true
}

export function recordPivotAdd(journal: EditJournal, pivot: WorkbookPivotAdd): void {
  journal.pivotAdds.push(pivot)
}

export interface SparklineAddEntry {
  readonly id: string
  readonly sheetId: string
  readonly type: 'line' | 'column' | 'stacked'
  readonly color?: string | undefined
  /// Where they stand now: every move takes them along (edit-journal-moves.ts).
  readonly cells: readonly SparklineCell[]
}
export interface SparklineCell {
  readonly cell: string
  readonly sourceRef: string
  /// where a move took it, when that may be another sheet than its group's
  readonly sheetId?: string
}

export function recordSparklineAdd(journal: EditJournal, entry: SparklineAddEntry): void {
  journal.sparklineAdds.push(entry)
}

export function removeSparklineAdd(journal: EditJournal, id: string): boolean {
  const index = journal.sparklineAdds.findIndex((entry) => entry.id === id)
  if (index < 0) return false
  journal.sparklineAdds.splice(index, 1)
  return true
}

/// The added sparklines that have cells, by the sheet these are on, for the screen and the save.
export function toSaveSparklineAdds(journal: EditJournal): {
  sheetId: string
  type: 'line' | 'column' | 'stacked'
  color?: string
  cells: { cell: string; sourceRef: string }[]
}[] {
  return journal.sparklineAdds.flatMap(({ sheetId: home, type, color, cells }) =>
    [...new Set(cells.map(({ sheetId = home }) => sheetId))]
      .filter((sheetId) => !isSheetRemoved(journal, sheetId))
      .map((sheetId) => ({
        sheetId,
        type,
        ...(color === undefined ? {} : { color }),
        cells: cells
          .filter((cell) => (cell.sheetId ?? home) === sheetId)
          .map(({ cell, sourceRef }) => ({ cell, sourceRef })),
      })),
  )
}

/// Removes a session-added table (convert-to-range semantics: the baked
/// cells stay). False for file-native tables — they are view-only.
export function removeTableAdd(journal: EditJournal, sheetId: string, name: string): boolean {
  const index = journal.tableAdds.findIndex(
    (table) => table.sheetId === sheetId && table.name.toLowerCase() === name.toLowerCase(),
  )
  if (index < 0) return false
  journal.tableAdds.splice(index, 1)
  return true
}

/// Session pivot adds for the save request; pivots whose output or source
/// sheet was removed drop.
export function toSavePivotAdds(journal: EditJournal): WorkbookPivotAdd[] {
  return journal.pivotAdds.filter(
    (pivot) =>
      !isSheetRemoved(journal, pivot.sheetId) && !isSheetRemoved(journal, pivot.sourceSheetId),
  )
}

export function recordVisualAdd(journal: EditJournal, visual: WorkbookVisualObject): void {
  journal.visualAdds.push(visual)
}

export interface VisualEditEntry {
  readonly sheetId: string
  readonly drawingPath: string
  readonly drawingIndex: number
  readonly remove?: true
  readonly anchor?: WorkbookVisualObject['anchor']
  readonly image?: WorkbookVisualEdit['image']
  /** '': decorative */
  readonly altText?: string
  /// New xfrm ext in EMU (a rotated shape resized through its AABB).
  readonly frameSize?: { readonly width: number; readonly height: number }
}

/// Records a move/resize, picture replacement or removal of a visual already in the
/// file. False when the visual carries no drawing locator (its part shape
/// is one the sidecar could not pin down) — the caller shows a message.
export function recordVisualEdit(
  journal: EditJournal,
  visual: WorkbookVisualObject,
  changes: {
    remove?: true
    anchor?: WorkbookVisualObject['anchor']
    image?: WorkbookVisualEdit['image']
    altText?: string
    frameSize?: { width: number; height: number }
  },
): boolean {
  if (visual.drawingPath === undefined || visual.drawingIndex === undefined) return false
  const previous = journal.visualEdits.get(visual.id)
  // A removal wins over any earlier move; a later move revives nothing.
  const remove = changes.remove ?? previous?.remove
  const anchor = changes.anchor ?? previous?.anchor
  const frameSize = changes.frameSize ?? previous?.frameSize
  const image = changes.image ?? previous?.image
  const altText = changes.altText ?? previous?.altText
  journal.visualEdits.set(visual.id, {
    sheetId: visual.sheetId,
    drawingPath: visual.drawingPath,
    drawingIndex: visual.drawingIndex,
    ...(remove ? { remove: true as const } : {}),
    ...(anchor ? { anchor } : {}),
    ...(frameSize ? { frameSize } : {}),
    ...(image ? { image } : {}),
    ...(altText === undefined ? {} : { altText }),
  })
  return true
}

/// Drops a session visual outright (its object only exists in the journal).
export function removeVisualAdd(journal: EditJournal, visualId: string): boolean {
  const index = journal.visualAdds.findIndex((visual) => visual.id === visualId)
  if (index < 0) return false
  journal.visualAdds.splice(index, 1)
  return true
}

/// In-place edit (move/resize/retext/replace picture) of a session visual; the
/// save writes the updated object, so no separate edit record is needed.
/// False when the id is not a session visual (file visuals are view-only).
export function updateVisualAdd(
  journal: EditJournal,
  visualId: string,
  changes: {
    anchor?: WorkbookVisualObject['anchor']
    text?: string
    fillColor?: string
    imageDataUrl?: string
    altText?: string
  },
): boolean {
  const index = journal.visualAdds.findIndex((visual) => visual.id === visualId)
  const current = journal.visualAdds[index]
  if (!current) return false
  journal.visualAdds[index] = {
    ...current,
    ...(changes.anchor === undefined ? {} : { anchor: changes.anchor }),
    ...(changes.text === undefined ? {} : { text: changes.text }),
    ...(changes.fillColor === undefined ? {} : { fillColor: changes.fillColor }),
    ...(changes.altText === undefined ? {} : { altText: changes.altText }),
    ...(changes.imageDataUrl === undefined
      ? {}
      : { mediaDataUrl: changes.imageDataUrl, mediaType: 'image/png' }),
  }
  return true
}

/// Session table adds for the save request; tables on removed sheets drop.
export function toSaveTableAdds(journal: EditJournal): WorkbookTableAdd[] {
  return journal.tableAdds.filter((table) => !isSheetRemoved(journal, table.sheetId))
}

/// File-visual edits for the save request; edits on removed sheets drop
/// (the sheet removal takes the whole drawing part with it).
export function toSaveVisualEdits(journal: EditJournal): WorkbookVisualEdit[] {
  const edits: WorkbookVisualEdit[] = []
  for (const entry of journal.visualEdits.values()) {
    if (isSheetRemoved(journal, entry.sheetId)) continue
    edits.push({
      drawingPath: entry.drawingPath,
      drawingIndex: entry.drawingIndex,
      ...(entry.remove ? { remove: true as const } : {}),
      ...(entry.anchor ? { anchor: entry.anchor } : {}),
      ...(entry.frameSize ? { frameSize: entry.frameSize } : {}),
      ...(entry.image ? { image: entry.image } : {}),
      ...(entry.altText ? { altText: entry.altText } : {}),
      ...(entry.altText === '' ? { decorative: true as const } : {}),
    })
  }
  return edits
}

/// Converts session visuals to the save-request wire shape. Skips visuals on
/// removed sheets and anything that is not a supported chart or shape.
export function toSaveVisualAdds(journal: EditJournal): WorkbookVisualAdd[] {
  const additions: WorkbookVisualAdd[] = []
  for (const visual of journal.visualAdds) {
    if (isSheetRemoved(journal, visual.sheetId)) continue
    const alt = visual.altText === undefined ? {} : { altText: visual.altText }
    if (visual.kind === 'image') {
      const mediaType = (['image/png', 'image/jpeg', 'image/gif'] as const).find(
        (type) => type === visual.mediaType,
      )
      const base64 = visual.mediaDataUrl?.split(',')[1]
      if (!mediaType || !base64) continue
      additions.push({
        sheetId: visual.sheetId,
        anchor: visual.anchor,
        image: { mediaType, base64, ...alt },
      })
      continue
    }
    if (visual.kind === 'shape') {
      const shapeType = ADDABLE_SHAPE_TYPES.find((type) => type === visual.shapeType)
      if (!shapeType) continue
      additions.push({
        sheetId: visual.sheetId,
        anchor: visual.anchor,
        shape: {
          shapeType,
          ...alt,
          ...(visual.fillColor === undefined ? {} : { fillColor: visual.fillColor }),
          ...(visual.text === undefined ? {} : { text: visual.text }),
          ...(visual.name === 'TextBox' ? { isTextBox: true } : {}),
        },
      })
      continue
    }
    if (visual.kind !== 'chart' || !visual.chart) continue
    const chartType =
      visual.chart.chartTypes.includes('barChart') && visual.chart.chartTypes.includes('lineChart')
        ? 'combo'
        : visual.chart.chartTypes.includes('pieChart')
          ? 'pie'
          : visual.chart.chartTypes.includes('doughnutChart')
            ? 'doughnut'
            : visual.chart.chartTypes.includes('scatterChart')
              ? 'scatter'
              : visual.chart.chartTypes.includes('radarChart')
                ? 'radar'
                : visual.chart.chartTypes.includes('lineChart')
                  ? 'line'
                  : visual.chart.chartTypes.includes('areaChart')
                    ? 'area'
                    : visual.chart.chartTypes.includes('barChart')
                      ? visual.chart.barDirection === 'bar'
                        ? 'bar'
                        : 'column'
                      : null
    if (chartType === null) continue
    const axisTitles = {
      ...(typeof visual.chart.axisTitles?.category === 'string' && visual.chart.axisTitles.category
        ? { category: visual.chart.axisTitles.category }
        : {}),
      ...(typeof visual.chart.axisTitles?.value === 'string' && visual.chart.axisTitles.value
        ? { value: visual.chart.axisTitles.value }
        : {}),
    }
    additions.push({
      sheetId: visual.sheetId,
      anchor: visual.anchor,
      chart: {
        chartType,
        title: visual.chart.title,
        ...alt,
        ...(visual.chart.pivotTable === undefined ? {} : { pivotTable: visual.chart.pivotTable }),
        series: visual.chart.series.map((series) => ({
          ...seriesPlot(series),
          name: series.name,
          categories: [...series.categories],
          values: series.values,
          ...(series.blanks === undefined ? {} : { blanks: series.blanks }),
          ...(series.valuesRef === undefined ? {} : { valuesRef: series.valuesRef }),
          ...(series.categoriesRef === undefined ? {} : { categoriesRef: series.categoriesRef }),
          ...(series.categoryFormat === undefined ? {} : { categoryFormat: series.categoryFormat }),
          ...(series.color === undefined ? {} : { color: series.color }),
          ...(series.trendlines === undefined ? {} : { trendlines: series.trendlines }),
          ...(series.errorBars === undefined ? {} : { errorBars: series.errorBars }),
          ...(series.pointColors === undefined || series.pointColors.length === 0
            ? {}
            : {
                pointColors: Object.fromEntries(
                  series.pointColors.map((point) => [String(point.index), point.color]),
                ),
              }),
          ...(series.explosionPct === undefined
            ? {}
            : { explosionPct: Math.round(series.explosionPct) }),
          ...(series.pointExplosions === undefined || series.pointExplosions.length === 0
            ? {}
            : {
                pointExplosions: Object.fromEntries(
                  series.pointExplosions.map((point) => [
                    String(point.index),
                    Math.round(point.pct),
                  ]),
                ),
              }),
        })),
        ...(visual.chart.legend === undefined ? {} : { legend: visual.chart.legend }),
        // The read-only combined mode narrows to the closest writable one.
        ...(visual.chart.dataLabels === undefined
          ? {}
          : {
              dataLabels:
                visual.chart.dataLabels === 'category-value-percent'
                  ? 'category-percent'
                  : visual.chart.dataLabels,
            }),
        ...(visual.chart.dataLabelPosition === undefined
          ? {}
          : { dataLabelPosition: visual.chart.dataLabelPosition }),
        ...(visual.chart.dataLabelFormat === undefined
          ? {}
          : { dataLabelFormat: visual.chart.dataLabelFormat }),
        ...(Object.keys(axisTitles).length === 0 ? {} : { axisTitles }),
        ...(visual.chart.grouping === undefined ? {} : { grouping: visual.chart.grouping }),
        ...(visual.chart.gridlines === undefined ? {} : { gridlines: visual.chart.gridlines }),
        ...(visual.chart.valueAxis === undefined ? {} : { valueAxis: visual.chart.valueAxis }),
        ...(visual.chart.gapWidthPct === undefined
          ? {}
          : { gapWidthPct: Math.round(visual.chart.gapWidthPct) }),
        ...(visual.chart.holeSizePct === undefined
          ? {}
          : { holeSizePct: Math.round(visual.chart.holeSizePct) }),
      },
    })
  }
  return additions
}

export function toSaveChartEdits(journal: EditJournal): WorkbookChartEdit[] {
  return [...journal.chartEdits].map(([chartPath, edit]) => ({ chartPath, ...edit }))
}
