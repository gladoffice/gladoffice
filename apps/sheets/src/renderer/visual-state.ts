// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The part of the workbook visuals the rest of the editor reads (docs/spec/editors.md,
// Sheets chrome, First open): selection, drag and chart-editor state, the installed
// frames printing places, and the anchor arithmetic. It stays in the first open;
// WorkbookVisuals.tsx, which draws and edits the visuals, loads when a workbook has any.
import type { WorkbookVisualObject } from '../shared/desktop-api'
import type { ChartDialogKind, ChartElementRef } from './panel-models'
import type { UniverWorksheet } from './univer-state'

/// The frame each installed visual was given, in unzoomed sheet px: what the
/// print layout positions its snapshot by (`data-print-visual` marks the node).
export interface InstalledVisualFrame {
  readonly visual: WorkbookVisualObject
  readonly fromRow: number
  readonly fromColumn: number
  readonly toRow: number
  readonly toColumn: number
  readonly marginX: number
  readonly marginY: number
  readonly width: number
  readonly height: number
}

const installedFrames = new Map<string, InstalledVisualFrame[]>()

export function installedVisualFrames(sheetId: string): readonly InstalledVisualFrame[] {
  return installedFrames.get(sheetId) ?? []
}

export function setInstalledVisualFrames(sheetId: string, frames: InstalledVisualFrame[]): void {
  installedFrames.set(sheetId, frames)
}

/// Reinstalls must not run mid-drag: disposing the dragged node kills its
/// pointer capture and the drag dies silently. Install queues poll this and
/// wait for the drop.
let activeDragCount = 0

export function isVisualDragActive(): boolean {
  return activeDragCount > 0
}

export function trackVisualDrag(active: boolean): void {
  activeDragCount += active ? 1 : -1
}

/// Reinstalls also wait while an inline chart editor is open — disposing its
/// float DOM would silently discard everything typed into it.
let openEditorCount = 0

export function isChartEditorOpen(): boolean {
  return openEditorCount > 0
}

export function trackChartEditorOpen(): () => void {
  openEditorCount += 1
  return () => {
    openEditorCount -= 1
  }
}

interface VisualSelectionListener {
  readonly select: (visual: WorkbookVisualObject) => void
  readonly deselect: () => void
}

/// Selection lives here, not in DOM focus: reinstalls and Univer's own DOM
/// churn drop focus, but the id survives and the remounted wrapper re-renders
/// selected. A module singleton avoids threading callbacks through every
/// install call site; the app mirrors it for the contextual ribbon tab.
let selectedVisualId: string | null = null
const selectionSubscribers = new Set<() => void>()
let selectionListener: VisualSelectionListener | null = null

export function selectVisual(visual: WorkbookVisualObject | null): void {
  const nextId = visual?.id ?? null
  if (nextId !== selectedVisualId) {
    selectedVisualId = nextId
    for (const notify of selectionSubscribers) notify()
    // Element selection never outlives its chart's selection.
    if (selectedChartElement && selectedChartElement.visualId !== nextId) {
      selectedChartElement = null
      for (const notify of elementSubscribers) notify()
    }
  }
  if (visual) selectionListener?.select(visual)
  else selectionListener?.deselect()
}

export const isSelectedVisual = (visualId: string): boolean => selectedVisualId === visualId

export function subscribeVisualSelection(notify: () => void): () => void {
  selectionSubscribers.add(notify)
  return () => selectionSubscribers.delete(notify)
}

/// Clears the selection; with `onlyId`, only when that visual is selected
/// (deleting one visual must not deselect another).
export function clearVisualSelection(onlyId?: string): void {
  if (onlyId !== undefined && onlyId !== selectedVisualId) return
  selectVisual(null)
}

export function setVisualSelectionListener(listener: VisualSelectionListener | null): void {
  selectionListener = listener
}

/// Selection of an element INSIDE a chart (ChartElementRef). Module store for
/// the same reason as the visual selection.
let selectedChartElement: { visualId: string; element: ChartElementRef } | null = null
const elementSubscribers = new Set<() => void>()

export function setChartElementSelection(visualId: string, element: ChartElementRef | null): void {
  selectedChartElement = element === null ? null : { visualId, element }
  for (const notify of elementSubscribers) notify()
}

export function getChartElementSelection(): { visualId: string; element: ChartElementRef } | null {
  return selectedChartElement
}

export function subscribeChartElementSelection(notify: () => void): () => void {
  elementSubscribers.add(notify)
  return () => elementSubscribers.delete(notify)
}

/// Context-menu / dialog requests bubble to the app through one listener
/// (same recipe as the visual-selection listener).
let chartDialogListener: ((editKey: string, dialog: ChartDialogKind) => void) | null = null

export function setChartDialogListener(
  listener: ((editKey: string, dialog: ChartDialogKind) => void) | null,
): void {
  chartDialogListener = listener
}

export function requestChartDialog(editKey: string, dialog: ChartDialogKind): void {
  chartDialogListener?.(editKey, dialog)
}

/// xlsx drawing offsets are EMU; 9525 EMU per CSS pixel at 96dpi.
export const EMU_PER_PIXEL = 9525

/// One edge of a drawing anchor: a cell index plus a pixel offset inside
/// that cell (the px equivalent of xlsx's `<xdr:col>` + `<xdr:colOff>`).
export interface AnchorMarker {
  index: number
  offset: number
}

export const markerFrom = (index: number, offsetEmu: number): AnchorMarker => ({
  index,
  offset: offsetEmu / EMU_PER_PIXEL,
})

/// Move a marker by a pixel delta, carrying across real row/column sizes.
/// Clamps at the sheet start and inside the last row/column.
export function walkMarker(
  marker: AnchorMarker,
  delta: number,
  sizeOf: (index: number) => number,
  maxIndex: number,
): AnchorMarker {
  let index = Math.min(marker.index, maxIndex)
  let offset = marker.offset + delta
  while (offset < 0 && index > 0) {
    index -= 1
    offset += sizeOf(index)
  }
  if (offset < 0) offset = 0
  while (index < maxIndex && offset >= sizeOf(index)) {
    offset -= sizeOf(index)
    index += 1
  }
  if (index >= maxIndex) offset = Math.min(offset, sizeOf(maxIndex))
  return { index, offset }
}

/// xlsx sheet limits: drags may leave the data-sized lazy grid (install
/// grows it to the anchor), but never the real spreadsheet bounds.
export const XLSX_MAX_COLUMN = 16383
export const XLSX_MAX_ROW = 1048575

/// The sheet config, and column widths and row heights for walkMarker. The lazy
/// grid is data-sized; past its edge they are the sheet defaults, which Univer
/// gives new rows/columns.
export function gridSizes(worksheet: UniverWorksheet) {
  const config = worksheet.getSheet().getConfig()
  const gridColumns = worksheet.getMaxColumns()
  const gridRows = worksheet.getMaxRows()
  const columnWidth = (index: number): number =>
    index < gridColumns
      ? Math.max(worksheet.getColumnWidth(index), 1)
      : Math.max(config.defaultColumnWidth, 1)
  const rowHeight = (index: number): number =>
    index < gridRows
      ? Math.max(worksheet.getRowHeight(index), 1)
      : Math.max(config.defaultRowHeight, 1)
  return { config, columnWidth, rowHeight }
}

/// Marker pair → xlsx twoCellAnchor fields.
export function anchorFromMarkers(
  fromX: AnchorMarker,
  fromY: AnchorMarker,
  toX: AnchorMarker,
  toY: AnchorMarker,
): WorkbookVisualObject['anchor'] {
  return {
    fromRow: fromY.index,
    fromColumn: fromX.index,
    fromRowOffset: Math.round(fromY.offset * EMU_PER_PIXEL),
    fromColumnOffset: Math.round(fromX.offset * EMU_PER_PIXEL),
    toRow: toY.index,
    toColumn: toX.index,
    toRowOffset: Math.round(toY.offset * EMU_PER_PIXEL),
    toColumnOffset: Math.round(toX.offset * EMU_PER_PIXEL),
  }
}

type ChartMetadata = NonNullable<WorkbookVisualObject['chart']>

/// A chart converts only when it has exactly one supported plot type.
/// Single-plot column/bar/line/area/pie/doughnut charts convert; everything
/// else (scatter, combos, 3D) fails closed at save time — reject up front.
export function convertibleType(chart: ChartMetadata): string | null {
  if (chart.chartTypes.length !== 1) return null
  const only = chart.chartTypes[0]
  if (only === 'lineChart') return 'line'
  if (only === 'areaChart') return 'area'
  if (only === 'barChart') return chart.barDirection === 'bar' ? 'bar' : 'column'
  if (only === 'pieChart') return 'pie'
  if (only === 'doughnutChart') return 'doughnut'
  return null
}
