// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Excel-parity shape draw mode for the grid: picking a shape in the ribbon
 * gallery arms a crosshair over the sheet; a single click inserts the
 * predefined 1x1 inch shape at the click point, a drag draws a custom-size one
 * (Shift constrains to a square, Esc cancels). The gesture rectangle is
 * resolved into a twoCellAnchor by walking real row/column sizes from the
 * viewport's top-left cell.
 */
import { BooleanNumber } from '@univerjs/core'
import { IRenderManagerService, SHEET_VIEWPORT_KEY } from '@univerjs/engine-render'
import { listenForShapeDraw, shapeClipCss, type DrawRectPx } from '@gladoffice/ui/shape-clip'
import type { UniverRuntime } from './univer-state'
import { EMU_PER_PIXEL, walkMarker, type AnchorMarker } from './visual-state'
import type { WorkbookVisualObject } from '../shared/desktop-api'

/** Excel's predefined single-click insert size: 1x1 inch (96 CSS px). */
const DEFAULT_SHAPE_PX = 96
const XLSX_MAX_COLUMN = 16383
const XLSX_MAX_ROW = 1048575

/** Marker pair → xlsx twoCellAnchor fields. */
function anchorFromMarkers(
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

/**
 * One axis of the screen→anchor mapping. `originPx` is the visual position of
 * the origin marker: the reference cell's left edge, or its right edge on an
 * RTL sheet, where the logical column axis runs leftward on screen and the
 * `from` marker is the rectangle's visual right edge.
 */
export function anchorAxisMarkers(
  origin: AnchorMarker,
  originPx: number,
  rectStart: number,
  rectSize: number,
  zoom: number,
  rtl: boolean,
  sizeOf: (index: number) => number,
  maxIndex: number,
): { from: AnchorMarker; to: AnchorMarker } {
  const delta = rtl ? originPx - (rectStart + rectSize) : rectStart - originPx
  const from = walkMarker(origin, delta / zoom, sizeOf, maxIndex)
  const to = walkMarker(from, Math.max(rectSize, 1) / zoom, sizeOf, maxIndex)
  return { from, to }
}

/**
 * Screen rectangle → twoCellAnchor. The viewport's first visible cell gives
 * an on-screen reference (its DOMRect already reflects partial scroll and
 * frozen panes); real row/column sizes are walked from there.
 */
function rectToAnchor(
  runtime: UniverRuntime,
  rect: DrawRectPx,
): WorkbookVisualObject['anchor'] | null {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  if (!workbook || !worksheet) return null
  // getCellRect is relative to the grid's render surface — the largest canvas
  // in the container (the container itself has extra chrome above the grid)
  const hostEl = document.getElementById('univer-container')
  if (!hostEl) return null
  let surface: DOMRect | null = null
  for (const canvas of hostEl.querySelectorAll('canvas')) {
    const r = canvas.getBoundingClientRect()
    if (!surface || r.width * r.height > surface.width * surface.height) surface = r
  }
  if (!surface) return null
  // getCellRect is scene-space (it never reflects scroll — the home position
  // just happens to coincide), so subtract the main viewport's scroll. An RTL
  // sheet's home is the MAX horizontal scroll, so this is load-bearing there.
  const viewMain = runtime.univer
    .__getInjector()
    .get(IRenderManagerService)
    .getRenderById(workbook.getId())
    ?.scene?.getViewport(SHEET_VIEWPORT_KEY.VIEW_MAIN)
  const scrollX = viewMain?.viewportScrollX ?? 0
  const scrollY = viewMain?.viewportScrollY ?? 0
  const zoom = worksheet.getZoom() || 1
  let visible: { startRow: number; startColumn: number } | null
  let cellX: number
  let cellRight: number
  let cellY: number
  try {
    visible = worksheet.getVisibleRange()
    if (!visible) return null
    const cellRect = worksheet.getRange(visible.startRow, visible.startColumn, 1, 1).getCellRect()
    // Scene units scale by zoom on screen, so scroll-adjust in scene space
    // first and convert the result.
    cellX = surface.x + (cellRect.x - scrollX) * zoom
    cellRight = surface.x + (cellRect.right - scrollX) * zoom
    cellY = surface.y + (cellRect.y - scrollY) * zoom
  } catch {
    return null
  }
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
  const rtl = config.rightToLeft === BooleanNumber.TRUE
  const originX: AnchorMarker = { index: visible.startColumn, offset: 0 }
  const originY: AnchorMarker = { index: visible.startRow, offset: 0 }
  const x = anchorAxisMarkers(
    originX,
    rtl ? cellRight : cellX,
    rect.x,
    rect.w,
    zoom,
    rtl,
    columnWidth,
    XLSX_MAX_COLUMN,
  )
  const y = anchorAxisMarkers(originY, cellY, rect.y, rect.h, zoom, false, rowHeight, XLSX_MAX_ROW)
  return anchorFromMarkers(x.from, y.from, x.to, y.to)
}

/** The predefined single-click insert box; it grows leftward on RTL sheets. */
function clickInsertRect(runtime: UniverRuntime, x: number, y: number): DrawRectPx {
  const rtl =
    runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheet().getConfig().rightToLeft ===
    BooleanNumber.TRUE
  return { x: rtl ? x - DEFAULT_SHAPE_PX : x, y, w: DEFAULT_SHAPE_PX, h: DEFAULT_SHAPE_PX }
}

/**
 * The active-mode cancel lives on window (not module scope): dev HMR swaps the
 * module while a mode is armed, and the stale instance's listeners must still
 * be torn down by the replacement before it arms its own.
 */
const CANCEL_KEY = '__sheetShapeDrawCancel'
// Lazy: this module is imported by node-env test suites where window is absent
const cancelStore = (): Record<string, (() => void) | undefined> =>
  window as unknown as Record<string, (() => void) | undefined>

/** Arm the crosshair draw mode over the grid; commit receives the drawn anchor. */
export function startSheetShapeDraw(
  runtime: UniverRuntime,
  prst: string,
  commit: (anchor: WorkbookVisualObject['anchor']) => void,
): void {
  cancelStore()[CANCEL_KEY]?.()
  const host = document.getElementById('univer-container')
  if (!host) return
  host.classList.add('sheet-shape-drawing')

  let ghost: HTMLDivElement | null = null

  const updateGhost = (r: DrawRectPx) => {
    if (!ghost) {
      ghost = document.createElement('div')
      ghost.style.position = 'fixed'
      ghost.style.zIndex = '9999'
      ghost.style.pointerEvents = 'none'
      // Ghost of the default light-blue shape the gesture will insert
      ghost.style.background = 'rgba(221,235,247,0.75)'
      ghost.style.border = '1px solid #9db8d4'
      ghost.style.boxSizing = 'border-box'
      document.body.appendChild(ghost)
    }
    const clip = shapeClipCss(prst, r.w, r.h)
    ghost.style.clipPath = clip?.clipPath ?? ''
    ghost.style.borderRadius = clip?.borderRadius ?? ''
    ghost.style.left = `${r.x}px`
    ghost.style.top = `${r.y}px`
    ghost.style.width = `${r.w}px`
    ghost.style.height = `${r.h}px`
  }

  const cleanup = () => {
    delete cancelStore()[CANCEL_KEY]
    host.classList.remove('sheet-shape-drawing')
    stopListening()
    ghost?.remove()
    ghost = null
  }

  const stopListening = listenForShapeDraw(host, window, {
    preview: updateGhost,
    finish(rect, isClick) {
      const drawn = isClick ? clickInsertRect(runtime, rect.x, rect.y) : rect
      cleanup()
      const anchor = rectToAnchor(runtime, drawn)
      if (anchor) commit(anchor)
    },
    cancel: cleanup,
  })
  cancelStore()[CANCEL_KEY] = cleanup
}
