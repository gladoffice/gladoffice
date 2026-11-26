// SPDX-License-Identifier: Apache-2.0
// Inline SmartArt diagrams without Word's drawing part (no resolved layout to draw): each one is
// an outlined frame of its extent holding its node texts, laid out on lines the way inline
// pictures are, so the paragraph takes the room Word gives it (docs/spec/docs-word-fidelity.md, 1).
import type { DiagramDisplay } from './types'

/** One inline diagram: its wp:extent in px and its node texts */
export interface DiagramFrame {
  wPx: number
  hPx: number
  texts: string[]
}

/** the frame outline: document content, the same in both themes */
const FRAME_LINE_HEX = 'BFBFBF'

/**
 * Places the frames left to right, starting a new line when the next frame does not fit
 * `columnPx` (a frame wider than the column takes a line of its own); a line is as tall as its
 * tallest frame. Returns null for no frames.
 */
export function layoutDiagramFrames(
  frames: DiagramFrame[],
  columnPx: number,
): DiagramDisplay | null {
  if (frames.length === 0) return null
  const shapes: DiagramDisplay['shapes'] = []
  let x = 0
  let y = 0
  let lineH = 0
  let widthPx = 0
  for (const f of frames) {
    if (x > 0 && x + f.wPx > columnPx) {
      y += lineH
      x = 0
      lineH = 0
    }
    shapes.push({
      xPx: x,
      yPx: y,
      wPx: f.wPx,
      hPx: f.hPx,
      lnHex: FRAME_LINE_HEX,
      lnWPx: 1,
      ...(f.texts.length ? { texts: f.texts } : {}),
    })
    x += f.wPx
    lineH = Math.max(lineH, f.hPx)
    widthPx = Math.max(widthPx, x)
  }
  return { widthPx, heightPx: y + lineH, shapes }
}
