// SPDX-License-Identifier: Apache-2.0
import type { Rect } from '../geometry'
import type { PdfChar } from '../ir'

/** this many text lines cut by a candidate's edge veto it (a watermark over a page) */
export const ART_VETO_CUT_LINES = 2

/**
 * Body text lines the candidate's edge cuts through: a character inside and its
 * neighbour on the same line outside, closer than half the font size (one
 * word or one run of text). An illustration's labels sit wholly inside it; a
 * diagonal watermark or a large outlined logo laid over the page cuts every
 * line it crosses, and rasterizing it would drop the inside half of each line.
 */
export function cutTextLineCount(
  visibleChars: readonly PdfChar[],
  region: Rect,
  /** the least size and characters of a line of body text, by the caller's rules */
  bodyLine: { minSize: number; minChars: number },
  centerInside: (r: Rect, region: Rect) => boolean,
): number {
  const rows = new Map<number, PdfChar[]>()
  for (const c of visibleChars) {
    // body-size text only: chart tick labels may straddle the art's edge
    if (c.fontSize < bodyLine.minSize) continue
    const cy = (c.box.y0 + c.box.y1) / 2
    if (cy < region.y0 || cy > region.y1) continue
    const key = Math.round(c.originY / Math.max(1, c.fontSize / 2))
    const row = rows.get(key)
    if (row) row.push(c)
    else rows.set(key, [c])
  }
  let cut = 0
  for (const row of rows.values()) {
    if (row.length < bodyLine.minChars) continue
    row.sort((a, b) => a.box.x0 - b.box.x0)
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1]!
      const b = row[i]!
      if (centerInside(a.box, region) === centerInside(b.box, region)) continue
      if (b.box.x0 - a.box.x1 < Math.max(a.fontSize, b.fontSize) / 2) {
        cut++
        break
      }
    }
  }
  return cut
}
