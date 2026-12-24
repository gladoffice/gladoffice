// SPDX-License-Identifier: Apache-2.0
// Inline SmartArt diagrams without Word's drawing part (no resolved layout to draw): each one is
// an outlined frame of its extent holding its node texts, laid out on lines the way inline
// pictures are, so the paragraph takes the room Word gives it (docs/spec/docs-word-fidelity.md, 1).
import { drawingAnchorMeta, topLevelDrawings } from '../parse-drawing-geometry'
import { stripTextboxes } from '../parse-props'
import { EMU_PER_PX, plainText } from '../parse-xml-text'
import type { DiagramDisplay, SectionSettings } from '../types'

/** One inline diagram: its wp:extent in px and its node texts */
interface DiagramFrame {
  wPx: number
  hPx: number
  texts: string[]
}

/**
 * SmartArt without Word's drawing part: every inline diagram of the paragraph as a frame of its
 * extent with its node texts (`textOf`), on lines at the section's text column. Null when the
 * paragraph has text of its own, a diagram is anchored or none has a usable extent.
 */
export async function diagramFrames(
  xml: string,
  textOf: (frag: string) => Promise<string | null | undefined>,
  section: SectionSettings | undefined,
): Promise<DiagramDisplay | null> {
  if (plainText(stripTextboxes(xml)).trim() !== '') return null
  const diagrams = topLevelDrawings(xml).filter((f) => f.includes('r:dm='))
  if (diagrams.length === 0 || diagrams.some((f) => drawingAnchorMeta(f).anchored)) return null
  const frames = []
  for (const frag of diagrams) {
    const extent = /<wp:extent[^>]*\/?>/.exec(frag)?.[0] ?? ''
    const cx = parseInt(/\bcx\s*=\s*["'](\d+)["']/.exec(extent)?.[1] ?? '', 10)
    const cy = parseInt(/\bcy\s*=\s*["'](\d+)["']/.exec(extent)?.[1] ?? '', 10)
    if (!(cx > 0) || !(cy > 0)) return null
    const text = await textOf(frag)
    frames.push({
      wPx: Math.round(cx / EMU_PER_PX),
      hPx: Math.round(cy / EMU_PER_PX),
      texts: text ? text.split('\n') : [],
    })
  }
  const columnPx = section
    ? (section.pageWidth - section.marginLeft - section.marginRight) / 15
    : Infinity
  return layoutDiagramFrames(frames, columnPx)
}

/** the frame outline: document content, the same in both themes */
const FRAME_LINE_HEX = 'BFBFBF'

/**
 * Places the frames left to right, starting a new line when the next frame does not fit
 * `columnPx` (a frame wider than the column takes a line of its own); a line is as tall as its
 * tallest frame. Returns null for no frames.
 */
function layoutDiagramFrames(frames: DiagramFrame[], columnPx: number): DiagramDisplay | null {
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
