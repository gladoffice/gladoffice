// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Cell text on an RTL sheet: the font render extension patch (rtl-grid-mirror.ts). */
import { type Nullable, type IRange, WrapStrategy } from '@univerjs/core'
import { Font, type UniverRenderingContext, getDocsSkeletonPageSize } from '@univerjs/engine-render'
import type {
  SkeletonLike,
  DocumentsLike,
  RenderCtxLike,
  DocsRenderFontCtxLike,
} from '../rtl-grid-mirror-types'
import { isRtlSkeleton, mirrorSpanX } from '../rtl-grid-mirror'

/** Skeleton of the in-flight RTL Font.draw, for helpers without a skeleton arg. */
let activeRtlFontSkeleton: SkeletonLike | null = null

export function patchFontExtension(): void {
  const proto = Font.prototype as unknown as {
    getDocuments(): DocumentsLike | null | undefined
    draw(...args: unknown[]): unknown
    _clipRectangleForOverflow(
      ctx: RenderCtxLike,
      startRow: number,
      endRow: number,
      startColumn: number,
      endColumn: number,
      scale: number,
      rowAcc: number[],
      colAcc: number[],
      padding?: number,
    ): unknown
    _renderDocuments(
      ctx: UniverRenderingContext,
      row: number,
      col: number,
      renderFontCtx: DocsRenderFontCtxLike,
      overflowCache: { getValue(row: number, col: number): Nullable<IRange> },
    ): unknown
  }

  const origDraw = proto.draw
  proto.draw = function (...args: unknown[]) {
    const skeleton = args[2] as SkeletonLike
    activeRtlFontSkeleton = isRtlSkeleton(skeleton) ? skeleton : null
    try {
      return origDraw.apply(this, args)
    } finally {
      activeRtlFontSkeleton = null
    }
  }

  const origClip = proto._clipRectangleForOverflow
  proto._clipRectangleForOverflow = function (
    ctx: RenderCtxLike,
    startRow: number,
    endRow: number,
    startColumn: number,
    endColumn: number,
    scale: number,
    rowAcc: number[],
    colAcc: number[],
    padding = 0,
  ) {
    if (!activeRtlFontSkeleton) {
      return origClip.call(
        this,
        ctx,
        startRow,
        endRow,
        startColumn,
        endColumn,
        scale,
        rowAcc,
        colAcc,
        padding,
      )
    }
    const startY = rowAcc[startRow - 1] || 0
    const endY = rowAcc[endRow] ?? rowAcc[rowAcc.length - 1] ?? 0
    const startX = colAcc[startColumn - 1] || 0
    const endX = colAcc[endColumn] ?? colAcc[colAcc.length - 1] ?? 0
    const span = mirrorSpanX(startX, endX, activeRtlFontSkeleton.columnTotalWidth)
    ctx.rectByPrecision(
      span.startX + padding,
      startY + padding,
      span.endX - span.startX - 2 * padding,
      endY - startY - 2 * padding,
    )
    ctx.clip()
  }

  // Stock code takes the overflow box from startCell.startX / endCell.endX;
  // mirrored coords reverse that order and produce a negative width, so
  // normalize. Everything else matches the original implementation.
  const origRenderDocuments = proto._renderDocuments
  proto._renderDocuments = function (
    ctx: UniverRenderingContext,
    row: number,
    col: number,
    renderFontCtx: DocsRenderFontCtxLike,
    overflowCache: { getValue(row: number, col: number): Nullable<IRange> },
  ) {
    if (!activeRtlFontSkeleton) {
      return origRenderDocuments.call(this, ctx, row, col, renderFontCtx, overflowCache)
    }
    const documents = this.getDocuments()
    if (documents == null) throw new Error('documents is null')
    const { fontCache } = renderFontCtx
    if (!fontCache) return
    const { documentSkeleton, vertexAngle = 0, wrapStrategy } = fontCache
    if (!documentSkeleton) return
    const documentDataModel = documentSkeleton.getViewModel().getDataModel()
    let { startX, startY, endX, endY } = renderFontCtx
    const cellWidth = endX - startX
    const cellHeight = endY - startY
    if (wrapStrategy === WrapStrategy.WRAP && vertexAngle === 0) {
      documentDataModel.updateDocumentDataPageSize(endX - startX)
      documentSkeleton.calculate()
    } else {
      documentDataModel.updateDocumentDataPageSize(Number.POSITIVE_INFINITY)
    }
    const overflowRectangle = overflowCache.getValue(row, col)
    if (!(wrapStrategy === WrapStrategy.WRAP && vertexAngle === 0) && overflowRectangle) {
      const contentSize = getDocsSkeletonPageSize(documentSkeleton)
      const documentStyle = documentDataModel.getSnapshot().documentStyle
      if (contentSize && documentStyle) {
        const { width } = contentSize
        const { marginRight = 0, marginLeft = 0 } = documentStyle
        documentSkeleton
          .getViewModel()
          .getDataModel()
          .updateDocumentDataPageSize(width + marginLeft + marginRight)
        documentSkeleton.calculate()
      }
      const skeleton = renderFontCtx.spreadsheetSkeleton
      const endCell = skeleton.getCellWithCoordByIndex(
        overflowRectangle.endRow,
        overflowRectangle.endColumn,
      )
      const startCell = skeleton.getCellWithCoordByIndex(
        overflowRectangle.startRow,
        overflowRectangle.startColumn,
      )
      startX = Math.min(startCell.startX, endCell.startX)
      endX = Math.max(startCell.endX, endCell.endX)
      startY = startCell.startY
      endY = endCell.endY
    }
    documentSkeleton.makeDirty(false)
    documents.resize(cellWidth, cellHeight)
    documents.changeSkeleton(documentSkeleton).render(ctx, {
      viewBound: { left: 0, top: 0, right: endX - startX, bottom: endY - startY },
    })
  }
}
