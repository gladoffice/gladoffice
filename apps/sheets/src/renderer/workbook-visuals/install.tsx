// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { BooleanNumber, Quantity } from '@univerjs/core'
import { SheetCanvasFloatDomManagerService } from '@univerjs/preset-sheets-drawing'
import type { createUniver } from '../create-univer'
import { splitSheetRef } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookFile, WorkbookVisualObject } from '../../shared/desktop-api'
import type { ChartEditData, ChartVectorRead } from '../panel-models'
import { shapeRunFontSize } from '../shape-text-scale'
import type { ShapeParagraph } from '../shape-text-bullets'
import {
  type InstalledVisual,
  type InstalledVisualFrame,
  setInstalledVisualFrames,
  EMU_PER_PIXEL,
  keptSizes,
  walkMarker,
} from '../visual-state'
import {
  CORNER,
  markerSpan,
  lineSizes,
  anchorMarkers,
  floatDomLayout,
  EditableShapeVisual,
  WorkbookVisual,
} from './editable-frame'
import type { CellImageNow } from './cell-images-now'
import { useWorkbookMediaUrl } from './shape-image'
import { isComposing } from '@gladoffice/ui/composing'

type UniverRuntime = ReturnType<typeof createUniver>
type ActiveWorkbook = NonNullable<ReturnType<UniverRuntime['univerAPI']['getActiveWorkbook']>>
export type UniverWorksheet = NonNullable<ReturnType<ActiveWorkbook['getSheetBySheetId']>>

interface Disposable {
  dispose(): void
}

/// What installWorkbookVisuals actually needs from a workbook: the demo
/// workbook satisfies this with its snapshot visuals and a stable fake
/// sessionId; lazy mode passes the full WorkbookFile.
export interface VisualHost {
  readonly sessionId: WorkbookFile['sessionId']
  readonly visuals: readonly WorkbookVisualObject[]
  readonly date1904?: boolean | undefined
}

/// Chart edits key on the chart part path for file charts and on the visual
/// id for charts that only exist in memory (session adds, demo workbook);
/// the app-side handler routes on the key's shape.
export interface ChartEditing {
  readonly edits: ReadonlyMap<string, ChartEditData>
  readonly onEdit: (editKey: string, edit: ChartEditData) => void
  /// Reads a single-row/column range so series data-range edits can bake
  /// current sheet values into the chart cache. Throws on invalid ranges.
  readonly readVector?: (editKey: string, range: string) => Promise<ChartVectorRead>
}

export interface ShapeEditChanges {
  readonly anchor?: WorkbookVisualObject['anchor']
  /// New a:xfrm ext in EMU — rides along when resizing a rotated shape,
  /// whose anchor stores the rotated AABB rather than the true frame.
  readonly frameSize?: { readonly width: number; readonly height: number }
  readonly text?: string
  readonly imageDataUrl?: string
  /** '': decorative */
  readonly altText?: string
  readonly remove?: true
  /** the picture goes into this cell */
  readonly intoCell?: { sheetId: string; row: number; column: number; url: string }
}

interface ShapeEditing {
  /** true once the change is made (applyShapeEdit) */
  readonly onEdit: (visualId: string, changes: ShapeEditChanges) => boolean | void
}

/// Visuals created this session are fully editable in place: their whole
/// object lives in the journal, so anchor/text changes save for free.
/**
 * What a key does while a shape's text is edited: Enter commits, Escape restores the old
 * text, Shift+Enter is a new line. Keys that belong to an IME composition (picking a
 * Chinese, Japanese or Korean candidate) are the IME's, never the shape's.
 */
export function shapeTextKeyAction(event: {
  key: string
  shiftKey: boolean
  isComposing: boolean
  keyCode: number
}): 'commit' | 'cancel' | null {
  if (isComposing(event)) return null
  if (event.key === 'Escape') return 'cancel'
  if (event.key === 'Enter' && !event.shiftKey) return 'commit'
  return null
}

export function isEditableShape(visual: WorkbookVisualObject): boolean {
  return visual.kind === 'shape' && visual.id.startsWith('added-shape-')
}

/// Pictures pasted or inserted this session move/resize/delete the same way
/// (no text editing).
export function isEditableAddedImage(visual: WorkbookVisualObject): boolean {
  return visual.kind === 'image' && visual.id.startsWith('added-image-')
}

/// Images and shapes already in the file move/delete through a surgical
/// anchor edit, located by the sidecar's (drawingPath, drawingIndex) pair.
/// Charts keep their own editor; deletion routes through the same edit.
export function isEditableFileVisual(visual: WorkbookVisualObject): boolean {
  return (
    (visual.kind === 'image' || visual.kind === 'shape') &&
    !visual.id.startsWith('added-') &&
    visual.drawingPath !== undefined &&
    visual.drawingIndex !== undefined
  )
}

/// Charts move through the same anchor edit as images/shapes and delete
/// through a cascading one (the save also drops the chart part, rel, and
/// content-type override); session-added and demo charts live in memory.
/// Inline style of one run; the bullet marker borrows its paragraph's first
/// run without the underline. Caps are display-only so the stored text keeps
/// its casing on save.
export function shapeRunStyle(
  run: ShapeParagraph['runs'][number] | undefined,
  withDecoration: boolean,
) {
  if (!run) return {}
  return {
    ...(run.color ? { color: run.color } : {}),
    ...(run.bold ? { fontWeight: 700 } : {}),
    ...(run.italic ? { fontStyle: 'italic' } : {}),
    ...(withDecoration && run.underline ? { textDecoration: 'underline' } : {}),
    ...(run.size ? { fontSize: shapeRunFontSize(run.size) } : {}),
    ...(withDecoration && run.caps === 'all' ? { textTransform: 'uppercase' as const } : {}),
    ...(withDecoration && run.caps === 'small' ? { fontVariantCaps: 'small-caps' as const } : {}),
  }
}

function isEditableChart(visual: WorkbookVisualObject): boolean {
  if (visual.kind !== 'chart') return false
  if (visual.id.startsWith('added-') || visual.id.startsWith('demo-')) return true
  return visual.drawingPath !== undefined && visual.drawingIndex !== undefined
}

export const chartColors = [
  '#4472c4',
  '#ed7d31',
  '#a5a5a5',
  '#ffc000',
  '#5b9bd5',
  '#70ad47',
  '#264478',
  '#9e480e',
  '#636363',
  '#997300',
]

export type SeriesLike = {
  readonly color?: string | undefined
  readonly pointColors?: readonly { readonly index: number; readonly color: string }[] | undefined
}

export function seriesColor(series: SeriesLike | undefined, index: number): string {
  return series?.color ?? chartColors[index % chartColors.length] ?? '#4472c4'
}

export function keepSizes(
  worksheet: UniverWorksheet,
  visuals: readonly WorkbookVisualObject[],
  measurable: (visual: WorkbookVisualObject, from: number, to: number, column: number) => boolean,
) {
  const sizes = lineSizes(worksheet)
  for (const visual of visuals) {
    const { anchor } = visual
    if (!anchor.editAs || keptSizes.has(anchor)) continue
    const fixed = anchor.editAs === 'absolute'
    if (!measurable(visual, fixed ? 0 : anchor.fromRow, anchor.toRow, anchor.fromColumn)) continue
    const { columnWidth, rowHeight, ...at } = anchorMarkers(worksheet, anchor, sizes)
    const width = markerSpan(at.fromX, at.toX, columnWidth)
    const height = markerSpan(at.fromY, at.toY, rowHeight)
    if (width <= 0 && !columnWidth(at.fromX.index)) continue
    if (height <= 0 && !rowHeight(at.fromY.index)) continue
    keptSizes.set(anchor, {
      width,
      height,
      ...(fixed && {
        left: markerSpan(CORNER, at.fromX, columnWidth),
        top: markerSpan(CORNER, at.fromY, rowHeight),
      }),
    })
  }
  return sizes
}

export function installWorkbookVisuals(
  runtime: UniverRuntime,
  file: VisualHost,
  sheetId: string,
  chartEditing?: ChartEditing,
  shapeEditing?: ShapeEditing,
  measurable: Parameters<typeof keepSizes>[2] = () => true,
  before: InstalledVisual[] = [],
): InstalledVisual[] {
  const takeOut = () => before.splice(0).forEach((installed) => installed.dispose())
  const installed: InstalledVisual[] = []
  const frames: InstalledVisualFrame[] = []
  setInstalledVisualFrames(sheetId, frames)
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
  if (!worksheet) {
    takeOut()
    return []
  }
  const visuals = file.visuals.filter((candidate) => candidate.sheetId === sheetId)
  const sizes = keepSizes(worksheet, visuals, measurable)
  for (const visual of visuals) {
    if (visual.kind === 'group') continue
    const componentKey = `xlsx-${file.sessionId}-${visual.id}`
    const editable =
      isEditableShape(visual) ||
      isEditableAddedImage(visual) ||
      isEditableFileVisual(visual) ||
      isEditableChart(visual)
    // Lazy grids are sized to the data, but session-added visuals anchor
    // beyond it (default: two columns right of the data) — grow the grid so
    // the float keeps its frame instead of being clamped into a sliver.
    if (visual.anchor.toRow >= worksheet.getMaxRows()) {
      worksheet.setRowCount(visual.anchor.toRow + 1)
    }
    if (visual.anchor.toColumn >= worksheet.getMaxColumns()) {
      worksheet.setColumnCount(visual.anchor.toColumn + 1)
    }
    // An out-of-bounds anchor would throw in getRange and take every other
    // visual down with it — clamp the display range to the sheet.
    const maxRows = worksheet.getMaxRows()
    const maxColumns = worksheet.getMaxColumns()
    let fromRow = Math.min(visual.anchor.fromRow, maxRows - 1)
    let fromColumn = Math.min(visual.anchor.fromColumn, maxColumns - 1)
    let toRow = Math.min(visual.anchor.toRow, maxRows - 1)
    let toColumn = Math.min(visual.anchor.toColumn, maxColumns - 1)
    // Pixel-exact frame (Excel twoCellAnchor semantics): each marker is a
    // cell plus an EMU offset inside it, so the box runs from the `from`
    // marker to the `to` marker — not across the whole cell range.
    const { columnWidth, rowHeight, ...at } = anchorMarkers(worksheet, visual.anchor, sizes)
    let marginX = at.fromX.offset
    let marginY = at.fromY.offset
    let width = markerSpan(at.fromX, at.toX, columnWidth)
    let height = markerSpan(at.fromY, at.toY, rowHeight)
    // nothing but hidden lines under it
    if (width <= 0 && columnWidth(fromColumn) === 0) continue
    if (height <= 0 && rowHeight(fromRow) === 0) continue
    const { editAs } = visual.anchor
    if (editAs) {
      if (editAs === 'absolute') {
        ;({ index: fromColumn, offset: marginX } = walkMarker(
          at.fromX,
          0,
          columnWidth,
          maxColumns - 1,
        ))
        ;({ index: fromRow, offset: marginY } = walkMarker(at.fromY, 0, rowHeight, maxRows - 1))
      }
      toColumn = walkMarker(at.toX, 0, columnWidth, maxColumns - 1).index
      toRow = walkMarker(at.toY, 0, rowHeight, maxRows - 1).index
    }
    // A rotated shape's anchor holds its rotated bounds while xfrm ext keeps
    // the true frame; both share the same center. The float container clips
    // (Univer overflow-hidden), so re-anchor it to the AABB of the rotated
    // true frame — the component centers the ext box inside and rotates it.
    if (visual.rotation && visual.frameWidth && visual.frameHeight && width > 0 && height > 0) {
      const extWidth = visual.frameWidth / EMU_PER_PIXEL
      const extHeight = visual.frameHeight / EMU_PER_PIXEL
      const radians = (visual.rotation * Math.PI) / 180
      const aabbWidth =
        Math.abs(extWidth * Math.cos(radians)) + Math.abs(extHeight * Math.sin(radians))
      const aabbHeight =
        Math.abs(extWidth * Math.sin(radians)) + Math.abs(extHeight * Math.cos(radians))
      // it keeps its size over hidden lines, so they count for its centre too
      const whole = anchorMarkers(worksheet, visual.anchor, { all: sizes.all, shown: sizes.all })
      const fromX = walkMarker(
        { index: fromColumn, offset: marginX },
        (markerSpan(whole.fromX, whole.toX, whole.columnWidth) - aabbWidth) / 2,
        columnWidth,
        maxColumns - 1,
      )
      const fromY = walkMarker(
        { index: fromRow, offset: marginY },
        (markerSpan(whole.fromY, whole.toY, whole.rowHeight) - aabbHeight) / 2,
        rowHeight,
        maxRows - 1,
      )
      fromColumn = fromX.index
      fromRow = fromY.index
      marginX = fromX.offset
      marginY = fromY.offset
      toColumn = walkMarker(fromX, aabbWidth, columnWidth, maxColumns - 1).index
      toRow = walkMarker(fromY, aabbHeight, rowHeight, maxRows - 1).index
      width = aabbWidth
      height = aabbHeight
    }
    const range = worksheet.getRange(
      fromRow,
      fromColumn,
      Math.max(1, toRow + 1 - fromRow),
      Math.max(1, toColumn + 1 - fromColumn),
    )
    // Degenerate anchors (a zero marker span on BOTH axes): keep the legacy
    // behavior of filling the clamped cell range. Any real span stays a
    // marker frame with a 1px floor — tiny icons and hairlines (a line's
    // thin axis spans 0) must not balloon to their cell range, which turned
    // zero-height rules into cell-tall diagonals and icon parts into
    // cell-sized blobs.
    const framed = width > 0 || height > 0
    const frameWidth = Math.max(width, 1)
    const frameHeight = Math.max(height, 1)
    if (framed) {
      frames.push({
        visual,
        fromRow,
        fromColumn,
        toRow,
        toColumn,
        marginX,
        marginY,
        width: frameWidth,
        height: frameHeight,
      })
    }
    // RTL sheets mirror the float too (Excel keeps logical anchors; the box
    // lands mirrored). Univer positions the DOM from the anchor cell's
    // mirrored left edge, so restate the margin as "mirrored box left minus
    // that edge": colWidth(from) - marginX - width.
    const rtl = worksheet.getSheet().getConfig().rightToLeft === BooleanNumber.TRUE
    const anchoredMarginX = rtl ? columnWidth(fromColumn) - marginX - frameWidth : marginX
    const layout = framed
      ? floatDomLayout({
          width: frameWidth,
          height: frameHeight,
          marginX: anchoredMarginX,
          marginY,
        })
      : {}
    const frame = framed ? { width: frameWidth, height: frameHeight } : undefined
    // Univer keeps a float at its first place in the sheet when the lines before it change
    const grid = worksheet.getSkeleton()
    const place = JSON.stringify([
      componentKey,
      layout,
      grid?.rowStartY(fromRow),
      grid?.rowStartY(toRow + 1),
      grid?.colStartX(fromColumn),
      grid?.colStartX(toColumn + 1),
      // a mirrored sheet counts from its other edge
      rtl && grid?.colStartX(maxColumns),
    ])
    if (before[0]?.place === place) {
      installed.push(before.shift()!)
      continue
    }
    // with all behind it, as the order they are put in is the order they lie in
    takeOut()
    const component =
      shapeEditing && editable
        ? () => (
            <div className="xlsx-print-visual" data-print-visual={visual.id}>
              <EditableShapeVisual
                file={file}
                visual={visual}
                worksheet={worksheet}
                allowText={isEditableShape(visual)}
                chartEditing={chartEditing}
                onEdit={shapeEditing.onEdit}
                frame={frame}
              />
            </div>
          )
        : () => (
            <div className="xlsx-print-visual" data-print-visual={visual.id}>
              <WorkbookVisual
                file={file}
                visual={visual}
                chartEditing={chartEditing}
                frame={frame}
              />
            </div>
          )
    const registered = runtime.univerAPI.registerComponent(componentKey, component)
    const floating = worksheet.addFloatDomToRange(
      range,
      {
        componentKey,
        allowTransform: false,
        eventPassThrough: false,
      },
      layout,
      `${file.sessionId}-${visual.id}`,
    )
    installed.push({
      place: floating ? place : undefined,
      dispose() {
        registered.dispose()
        floating?.dispose()
      },
    })
  }
  takeOut()
  return installed
}

export interface SparklineGroupState {
  readonly type: 'line' | 'column' | 'stacked'
  readonly color?: string | undefined
  readonly negativeColor?: string | undefined
  readonly cells: readonly { readonly cell: string; readonly sourceRef: string }[]
}

const MAX_SPARKLINES_PER_SHEET = 200

/// In-cell minicharts: one pass-through float DOM per sparkline cell, values
/// read live from the grid (journal edits land there before the save).
export function installSparklines(
  runtime: UniverRuntime,
  groups: readonly SparklineGroupState[],
  sheetId: string,
): Disposable[] {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getSheetBySheetId(sheetId)
  if (!workbook || !worksheet) return []
  const sheetIdByName = new Map(
    workbook.getSheets().map((sheet) => [sheet.getSheetName(), sheet.getSheetId()] as const),
  )
  const disposables: Disposable[] = []
  let budget = MAX_SPARKLINES_PER_SHEET
  for (const [groupIndex, group] of groups.entries()) {
    for (const [cellIndex, entry] of group.cells.entries()) {
      if (budget <= 0) return disposables
      budget -= 1
      const split = splitSheetRef(entry.sourceRef)
      const source = split
        ? workbook.getSheetBySheetId(sheetIdByName.get(split.sheetName) ?? '')
        : worksheet
      if (!source) continue
      let values: number[]
      let host: { row: number; column: number }
      try {
        host = parseAddress(entry.cell.replace(/\$/g, ''))
        const grid = source
          .getRange((split?.range ?? entry.sourceRef).replace(/\$/g, ''))
          .getRawValues() as (string | number | boolean | null | undefined)[][]
        values = grid.flat().map((value) => {
          const numeric = typeof value === 'number' ? value : Number(String(value ?? '').trim())
          return Number.isFinite(numeric) ? numeric : 0
        })
      } catch {
        continue
      }
      if (values.length === 0) continue
      const componentKey = `sparkline-${sheetId}-${groupIndex}-${cellIndex}`
      disposables.push(
        runtime.univerAPI.registerComponent(componentKey, () => (
          <Sparkline
            values={values}
            type={group.type}
            color={group.color}
            negativeColor={group.negativeColor}
          />
        )),
      )
      const range = worksheet.getRange(host.row, host.column, 1, 1)
      const floating = drawInCell(runtime, worksheet, range, componentKey)
      if (floating) disposables.push(floating)
    }
  }
  return disposables
}

/// A drawing in a cell, whose clicks are the cell's.
function drawInCell(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  range: Parameters<UniverWorksheet['addFloatDomToRange']>[0],
  componentKey: string,
) {
  const floating = worksheet.addFloatDomToRange(
    range,
    { componentKey, allowTransform: false, eventPassThrough: true },
    {},
    componentKey,
  )
  const layers = runtime.univer
    .__getInjector()
    .get(SheetCanvasFloatDomManagerService, Quantity.OPTIONAL)
  const info = floating && layers?.getFloatDomInfo(floating.id)
  // the element passes its clicks on to the canvas, where Univer's unseen rect would keep them
  if (info) info.rect.evented = false
  return floating
}

/// In-cell rich-value pictures ("place picture in cell"): one pass-through
/// float DOM per host cell, bytes fetched through the same media IPC as
/// floating images.
export function installCellImages(
  runtime: UniverRuntime,
  sessionId: string,
  images: readonly CellImageNow[],
  sheetId: string,
): Disposable[] {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getSheetBySheetId(sheetId)
  if (!workbook || !worksheet) return []
  const disposables: Disposable[] = []
  for (const image of images) {
    if (image.row >= worksheet.getMaxRows() || image.column >= worksheet.getMaxColumns()) continue
    const componentKey = `cell-image-${sessionId}-${sheetId}-${image.id}`
    disposables.push(
      runtime.univerAPI.registerComponent(componentKey, () => (
        <CellImage sessionId={sessionId} image={image} />
      )),
    )
    const range =
      worksheet.getCellMergeData(image.row, image.column) ??
      worksheet.getRange(image.row, image.column, 1, 1)
    const floating = drawInCell(runtime, worksheet, range, componentKey)
    if (floating) disposables.push(floating)
  }
  return disposables
}

/// Excel fits the picture inside the cell box, preserving its aspect ratio;
/// while the bytes load the cell just stays blank.
function CellImage({
  sessionId,
  image,
}: {
  readonly sessionId: string
  readonly image: CellImageNow
}): React.JSX.Element | null {
  const read = useWorkbookMediaUrl(image.url ? undefined : sessionId, image.id)
  const { url, unavailable } = image.url ? { ...read, url: image.url } : read
  if (unavailable || !url) return null
  return (
    <div className="xlsx-cell-image">
      <img src={url} alt="" />
    </div>
  )
}

function Sparkline({
  values,
  type,
  color,
  negativeColor,
}: {
  readonly values: readonly number[]
  readonly type: SparklineGroupState['type']
  readonly color?: string | undefined
  readonly negativeColor?: string | undefined
}): React.JSX.Element {
  const stroke = color ?? '#376092'
  const negative = negativeColor ?? '#d00000'
  const width = 100
  const height = 26
  if (type === 'line') {
    const minimum = Math.min(...values)
    const maximum = Math.max(...values)
    const span = maximum - minimum || 1
    const count = Math.max(1, values.length - 1)
    const points = values
      .map(
        (value, index) =>
          `${2 + (index / count) * (width - 4)},${height - 3 - ((value - minimum) / span) * (height - 6)}`,
      )
      .join(' ')
    return (
      <svg className="sparkline-svg" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        <polyline points={points} fill="none" stroke={stroke} strokeWidth="1.6" />
      </svg>
    )
  }
  // column / stacked (win-loss): bars around a zero baseline.
  const isWinLoss = type === 'stacked'
  const maximum = Math.max(...values.map((value) => Math.abs(value)), 0) || 1
  const barWidth = Math.max(1.5, (width - 4) / values.length - 1)
  const zeroY = height / 2
  return (
    <svg className="sparkline-svg" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      {values.map((value, index) => {
        const magnitude = isWinLoss
          ? value === 0
            ? 0
            : zeroY - 3
          : (Math.abs(value) / maximum) * (zeroY - 2)
        return (
          <rect
            key={index}
            x={2 + index * ((width - 4) / values.length)}
            y={value >= 0 ? zeroY - magnitude : zeroY}
            width={barWidth}
            height={Math.max(magnitude, value === 0 ? 0.5 : 1)}
            fill={value < 0 ? negative : stroke}
          />
        )
      })}
    </svg>
  )
}
