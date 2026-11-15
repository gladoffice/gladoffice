// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The mirrored column and row headers (rtl-grid-mirror.ts). */
import type { Nullable } from '@univerjs/core'
import {
  ColumnHeaderLayout,
  SpreadsheetColumnHeader,
  type SpreadsheetSkeleton,
  SHEET_VIEWPORT_KEY,
  type Scene,
  SpreadsheetRowHeader,
} from '@univerjs/engine-render'
import type { RenderCtxLike, SkeletonLike } from '../rtl-grid-mirror-types'
import { isRtlSkeleton } from '../rtl-grid-mirror'

/** Flip paint but keep glyphs upright: re-flip around each label's anchor. */
function withMirroredTextCtx(ctx: RenderCtxLike, totalWidth: number, run: () => void): void {
  ctx.save()
  ctx.translate(totalWidth, 0)
  ctx.scale(-1, 1)
  const origFillText = ctx.fillText
  ctx.fillText = function (text: string, x: number, y: number) {
    this.save()
    this.translate(x, y)
    this.scale(-1, 1)
    origFillText!.call(this, text, 0, 0)
    this.restore()
  }
  try {
    run()
  } finally {
    delete ctx.fillText
    ctx.restore()
  }
}

export function patchColumnHeader(): void {
  const layoutProto = ColumnHeaderLayout.prototype as unknown as {
    draw(ctx: RenderCtxLike, parentScale: unknown, skeleton: SkeletonLike): unknown
  }
  const origLayoutDraw = layoutProto.draw
  layoutProto.draw = function (ctx: RenderCtxLike, parentScale: unknown, skeleton: SkeletonLike) {
    if (!isRtlSkeleton(skeleton)) return origLayoutDraw.call(this, ctx, parentScale, skeleton)
    withMirroredTextCtx(ctx, skeleton.columnTotalWidth, () =>
      origLayoutDraw.call(this, ctx, parentScale, skeleton),
    )
  }

  // In RTL the strips are re-anchored, so stray renders into other viewports
  // (which stock geometry happened to clip away) must be filtered.
  const headerProto = SpreadsheetColumnHeader.prototype as unknown as {
    getSkeleton(): Nullable<SpreadsheetSkeleton>
    draw(ctx: unknown, bounds?: { viewportKey?: string }): unknown
  }
  const origHeaderDraw = headerProto.draw
  headerProto.draw = function (ctx: unknown, bounds?: { viewportKey?: string }) {
    if (isRtlSkeleton(this.getSkeleton())) {
      const key = bounds?.viewportKey
      if (
        key !== SHEET_VIEWPORT_KEY.VIEW_COLUMN_RIGHT &&
        key !== SHEET_VIEWPORT_KEY.VIEW_COLUMN_LEFT
      )
        return
    }
    return origHeaderDraw.call(this, ctx, bounds)
  }
}

function rowHeaderRtlShift(
  component: { getScene?(): Nullable<Scene> },
  skeleton: SkeletonLike,
): number {
  const scene = component.getScene?.()
  const engine = scene?.getEngine?.()
  if (!engine) return 0
  const scaleX = scene!.scaleX || 1
  return Math.max(0, engine.width / scaleX - skeleton.rowHeaderWidthAndMarginLeft)
}

export function patchRowHeader(): void {
  const proto = SpreadsheetRowHeader.prototype as unknown as {
    getSkeleton(): Nullable<SpreadsheetSkeleton>
    getScene?(): Nullable<Scene>
    draw(ctx: RenderCtxLike, bounds?: { viewportKey?: string }): unknown
    isHit(coord: { x: number; y: number }): unknown
  }
  const origDraw = proto.draw
  proto.draw = function (ctx: RenderCtxLike, bounds?: { viewportKey?: string }) {
    const skeleton = this.getSkeleton()
    if (!isRtlSkeleton(skeleton)) return origDraw.call(this, ctx, bounds)
    const key = bounds?.viewportKey
    if (key !== SHEET_VIEWPORT_KEY.VIEW_ROW_BOTTOM && key !== SHEET_VIEWPORT_KEY.VIEW_ROW_TOP)
      return
    ctx.save()
    ctx.translate(rowHeaderRtlShift(this, skeleton!), 0)
    origDraw.call(this, ctx, bounds)
    ctx.restore()
  }

  const origIsHit = proto.isHit
  proto.isHit = function (coord: { x: number; y: number }) {
    const skeleton = this.getSkeleton()
    if (!isRtlSkeleton(skeleton)) return origIsHit.call(this, coord)
    const shift = rowHeaderRtlShift(this, skeleton!)
    return origIsHit.call(this, { ...coord, x: coord.x - shift })
  }
}
