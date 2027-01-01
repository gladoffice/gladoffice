// SPDX-License-Identifier: Apache-2.0
// Paints the gradient fills of cells (cell-gradient.ts) in the grid.
import { Range, type IRange, type IScale } from '@univerjs/core'
import {
  SheetExtension,
  SpreadsheetExtensionRegistry,
  type IDrawInfo,
  type SpreadsheetSkeleton,
  type UniverRenderingContext,
} from '@univerjs/engine-render'
import { resolveStyleColor } from '@gladoffice/xlsx-gateway/domain/style-color'
import { gradientFlatColors, gradientOf } from './cell-gradient'

/// Just above the flat backgrounds (21), below the row and column highlight.
export class CellGradientExtension extends SheetExtension {
  readonly uKey = 'GladOfficeCellGradientExtension'
  protected Z_INDEX = 21.5

  override draw(
    ctx: UniverRenderingContext,
    _parentScale: IScale,
    skeleton: SpreadsheetSkeleton,
    diffRanges: IRange[] | undefined,
    drawInfo?: IDrawInfo,
  ): void {
    const { worksheet } = skeleton
    const cells = [...gradientFlatColors].flatMap(
      (rgb) => skeleton.stylesCache.background?.[rgb] ?? [],
    )
    if (!worksheet || cells.length === 0) return
    const fill = (row: number, column: number) => {
      if (!cells.some((cell) => cell.getValue(row, column))) return
      const gradient = gradientOf(worksheet.getComposedCellStyle(row, column).bg)
      if (!gradient || gradient.type === 'path') return
      const { mergeInfo } = skeleton.getCellWithCoordByIndex(row, column, false)
      const { startX, startY } = mergeInfo
      const [width, height] = [mergeInfo.endX - startX, mergeInfo.endY - startY]
      if (width <= 0 || height <= 0) return
      const angle = ((gradient.angle ?? 0) * Math.PI) / 180
      // from corner to corner along the angle, as a style sheet's gradient runs
      const half = (Math.abs(width * Math.cos(angle)) + Math.abs(height * Math.sin(angle))) / 2
      const [dx, dy] = [Math.cos(angle) * half, Math.sin(angle) * half]
      const [x, y] = [startX + width / 2, startY + height / 2]
      const paint = ctx.createLinearGradient(x - dx, y - dy, x + dx, y + dy)
      for (const { position, color } of gradient.stops)
        paint.addColorStop(position, resolveStyleColor(color))
      ctx.fillStyle = paint
      ctx.fillRect(startX, startY, width, height)
    }
    const ranges = diffRanges?.length
      ? diffRanges
      : (drawInfo?.viewRanges ?? [skeleton.rowColumnSegment])
    ctx.save()
    for (const range of ranges) {
      Range.foreach(range, (row, column) => {
        if (worksheet.getSpanModel().getMergeDataIndex(row, column) === -1) fill(row, column)
      })
      const { startRow, startColumn, endRow, endColumn } = range
      for (const merge of worksheet.getMergedCellRange(startRow, startColumn, endRow, endColumn))
        fill(merge.startRow, merge.startColumn)
    }
    ctx.restore()
  }
}

SpreadsheetExtensionRegistry.add(CellGradientExtension)
