// SPDX-License-Identifier: Apache-2.0
import type { Rect } from '../geometry'
import type { IrPage } from '../ir'

type PageFill = NonNullable<NonNullable<IrPage['shapes']>['fills']>[number]

const sameBox = (a: Rect, b: Rect): boolean =>
  Math.abs(a.x0 - b.x0) < 0.1 &&
  Math.abs(a.y0 - b.y0) < 0.1 &&
  Math.abs(a.x1 - b.x1) < 0.1 &&
  Math.abs(a.y1 - b.y1) < 0.1

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/**
 * An opaque fill painted again over an identical earlier one (LibreOffice paints
 * table cell shading twice) adds nothing but a second shape on the slide. It is
 * skipped unless a fill painted between the two overlaps it.
 */
export function repaintsEarlierFill(fills: readonly PageFill[], at: number): boolean {
  const fill = fills[at]!
  if (fill.alpha !== undefined && fill.alpha < 255) return false
  for (let i = at - 1; i >= 0; i--) {
    const earlier = fills[i]!
    if (
      sameBox(earlier.box, fill.box) &&
      earlier.color === fill.color &&
      (earlier.alpha === undefined || earlier.alpha >= 255)
    )
      return true
    if (overlaps(earlier.box, fill.box)) return false
  }
  return false
}
