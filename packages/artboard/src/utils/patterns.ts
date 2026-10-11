// SPDX-License-Identifier: Apache-2.0
// a:pattFill preset patterns as SVG: the 8 x 8 masks are pptx-render's own.
import { patternGrid } from '../../../pptx-render/src/pattern-fills'

/**
 * A preset's foreground cells as SVG path data in its 8 × 8 cell, for an SVG `<pattern>`
 * whose view box is that cell (the background fills the cell under it).
 */
export function patternPath(preset: string): string {
  const grid = patternGrid(preset)
  let d = ''
  grid.forEach((row, y) => {
    for (let x = 0; x < 8; x++) {
      if (!row[x]) continue
      // a run of set cells is one rectangle
      let end = x
      while (end + 1 < 8 && row[end + 1]) end++
      d += `M${x} ${y}h${end - x + 1}v1h${-(end - x + 1)}Z`
      x = end
    }
  })
  return d
}

/** one pattern cell in page px: PowerPoint's 8 device pixels at 96 dpi (12 px at 144) */
export const PATTERN_CELL = 12
