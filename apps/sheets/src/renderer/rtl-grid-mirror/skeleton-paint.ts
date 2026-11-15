// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The RTL mirror's skeleton geometry, gridline and border patches (rtl-grid-mirror.ts). */
import type { Nullable } from '@univerjs/core'
import { SpreadsheetSkeleton, Spreadsheet, Border } from '@univerjs/engine-render'
import type {
  CellCoordLike,
  SkeletonLike,
  ViewBoundLike,
  RenderCtxLike,
  BorderCacheValue,
} from '../rtl-grid-mirror-types'
import { mirrorSpanX, isRtlSkeleton, RTL_BORDER_TYPE_SWAP } from '../rtl-grid-mirror'

function mirrorCellCoord<T extends CellCoordLike>(
  cell: T,
  totalWidth: number,
  headerOffset: number,
): T {
  const span = mirrorSpanX(cell.startX, cell.endX, totalWidth, headerOffset)
  const mirrored = { ...cell, startX: span.startX, endX: span.endX }
  if (cell.mergeInfo) {
    const merge = mirrorSpanX(cell.mergeInfo.startX, cell.mergeInfo.endX, totalWidth, headerOffset)
    mirrored.mergeInfo = { ...cell.mergeInfo, startX: merge.startX, endX: merge.endX }
  }
  return mirrored
}

export function patchSkeletonGeometry(): void {
  const proto = SpreadsheetSkeleton.prototype as unknown as SkeletonLike & {
    getCellWithCoordByIndex(row: number, column: number, header?: boolean): Nullable<CellCoordLike>
    getNoMergeCellWithCoordByIndex(
      row: number,
      column: number,
      header?: boolean,
    ): Nullable<CellCoordLike>
    getColumnIndexByOffsetX(
      evtOffsetX: number,
      scaleX: number,
      scrollXY: { x: number; y: number },
      options?: unknown,
    ): number
    getOffsetRelativeToRowCol(
      offsetX: number,
      offsetY: number,
    ): { column: number; columnOffset: number }
    _getRangeByViewBounding(
      rowAcc: number[],
      colAcc: number[],
      viewBound: ViewBoundLike | undefined,
      isPrinting?: boolean,
    ): unknown
  }

  const origCellByIndex = proto.getCellWithCoordByIndex
  proto.getCellWithCoordByIndex = function (row: number, column: number, header = true) {
    const cell = origCellByIndex.call(this, row, column, header)
    if (!isRtlSkeleton(this) || !cell) return cell
    const offset = header === false ? 0 : this.rowHeaderWidthAndMarginLeft
    return mirrorCellCoord(cell, this.columnTotalWidth, offset)
  }

  const origNoMerge = proto.getNoMergeCellWithCoordByIndex
  proto.getNoMergeCellWithCoordByIndex = function (row: number, column: number, header = true) {
    const cell = origNoMerge.call(this, row, column, header)
    if (!isRtlSkeleton(this) || !cell) return cell
    const offset = header === false ? 0 : this.rowHeaderWidthAndMarginLeft
    return mirrorCellCoord(cell, this.columnTotalWidth, offset)
  }

  // Pointer x → column. The original maps the event offset to grid space via
  // gridX = offsetX / scaleX + scrollX - rowHeaderWidth; feed it a synthetic
  // offset whose grid position is the mirror of the real one.
  const origColByOffset = proto.getColumnIndexByOffsetX
  proto.getColumnIndexByOffsetX = function (
    evtOffsetX: number,
    scaleX: number,
    scrollXY: { x: number; y: number },
    options?: unknown,
  ) {
    if (!isRtlSkeleton(this))
      return origColByOffset.call(this, evtOffsetX, scaleX, scrollXY, options)
    const gridX = evtOffsetX / scaleX + scrollXY.x - this.rowHeaderWidthAndMarginLeft
    const mirroredEvt =
      (this.columnTotalWidth - gridX + this.rowHeaderWidthAndMarginLeft - scrollXY.x) * scaleX
    return origColByOffset.call(this, mirroredEvt, scaleX, scrollXY, options)
  }

  // Scroll-state round trip: viewportScrollX → (column, columnOffset) must
  // invert the mirrored getCellWithCoordByIndex so restores land back on the
  // same pixel.
  const origOffsetRelative = proto.getOffsetRelativeToRowCol
  proto.getOffsetRelativeToRowCol = function (offsetX: number, offsetY: number) {
    if (!isRtlSkeleton(this)) return origOffsetRelative.call(this, offsetX, offsetY)
    const total = this.columnTotalWidth
    const result = origOffsetRelative.call(this, total - offsetX, offsetY)
    const accumulation = this.columnWidthAccumulation
    const mirroredStart = total - (accumulation[result.column] ?? total)
    return { ...result, columnOffset: Math.max(0, offsetX - mirroredStart) }
  }

  // Visible-range culling (and lazy loading through getVisibleRange): the
  // horizontal view window shows the MIRRORED positions of logical columns.
  const origRangeByBounding = proto._getRangeByViewBounding
  proto._getRangeByViewBounding = function (
    rowAcc: number[],
    colAcc: number[],
    viewBound: ViewBoundLike | undefined,
    isPrinting?: boolean,
  ) {
    if (!isRtlSkeleton(this) || !viewBound) {
      return origRangeByBounding.call(this, rowAcc, colAcc, viewBound, isPrinting)
    }
    const offset = this.rowHeaderWidthAndMarginLeft
    const span = mirrorSpanX(viewBound.left, viewBound.right, this.columnTotalWidth, offset)
    return origRangeByBounding.call(
      this,
      rowAcc,
      colAcc,
      { ...viewBound, left: span.startX, right: span.endX },
      isPrinting,
    )
  }
}

export function patchSpreadsheetGridlines(): void {
  const proto = Spreadsheet.prototype as unknown as {
    getSkeleton(): Nullable<SpreadsheetSkeleton>
    _drawAuxiliary(ctx: RenderCtxLike): unknown
  }
  const origAuxiliary = proto._drawAuxiliary
  proto._drawAuxiliary = function (ctx: RenderCtxLike) {
    const skeleton = this.getSkeleton()
    if (!isRtlSkeleton(skeleton)) return origAuxiliary.call(this, ctx)
    // Gridlines and merge/overflow clears are text-free: a plain flip lands
    // every line at its mirrored position.
    ctx.save()
    ctx.translate(skeleton!.columnTotalWidth, 0)
    ctx.scale(-1, 1)
    origAuxiliary.call(this, ctx)
    ctx.restore()
  }
}

export function patchBorderExtension(): void {
  const proto = Border.prototype as unknown as {
    renderBorderByCell(
      renderBorderContext: { spreadsheetSkeleton: SkeletonLike },
      row: number,
      col: number,
      borderCacheItem: Record<string, BorderCacheValue>,
    ): unknown
  }
  const origRender = proto.renderBorderByCell
  proto.renderBorderByCell = function (
    renderBorderContext: { spreadsheetSkeleton: SkeletonLike },
    row: number,
    col: number,
    borderCacheItem: Record<string, BorderCacheValue>,
  ) {
    if (!isRtlSkeleton(renderBorderContext.spreadsheetSkeleton)) {
      return origRender.call(this, renderBorderContext, row, col, borderCacheItem)
    }
    const swapped: Record<string, BorderCacheValue> = {}
    for (const key of Object.keys(borderCacheItem)) {
      const item = borderCacheItem[key]
      if (!item) continue
      const mapped = RTL_BORDER_TYPE_SWAP[item.type]
      swapped[key] = mapped ? { ...item, type: mapped } : item
    }
    return origRender.call(this, renderBorderContext, row, col, swapped)
  }
}
