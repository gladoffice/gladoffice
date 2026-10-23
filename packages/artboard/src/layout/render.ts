// SPDX-License-Identifier: Apache-2.0
// The page as drawn at a preview width (docs/spec/auto-layout.md, Canvas rendering): each
// element at its resolved box, with its breakpoint's font size and alignment. The renderer
// draws the result as it draws any page.
import type { CanvasElement, Page } from '../types'
import { breakpointAt, effectiveElement, fontSizeAt, softText, type LayoutKind } from './breakpoints'
import type { Resolved } from './resolve'
import { scaleRunSizes } from '../text/runs'

/**
 * The page with every element moved to its resolved box (relative to its group, as
 * stored). A `scaleContent` group keeps its children's design geometry and carries
 * `drawScale`, the factor the renderer draws them at.
 */
export function resolvedPage(
  page: Page,
  boxes: Map<string, Resolved>,
  width: number,
  designWidth = width,
  kind: LayoutKind = 'site',
): Page {
  const bp = breakpointAt(width, kind)
  const visit = (els: CanvasElement[], ox: number, oy: number): CanvasElement[] =>
    els.map((el) => {
      const b = boxes.get(el.id)
      if (!b) return el
      if (b.hidden) return { ...el, hidden: true } as CanvasElement
      const eff = effectiveElement(el, bp)
      const out = { ...eff, x: b.x - ox, y: b.y - oy, width: b.width, height: b.height } as CanvasElement
      if (out.type === 'text') {
        out.fontSize = fontSizeAt(el, width, designWidth, kind)
        // runs with their own size scale with the box's size, as the export's `--fu` does
        if (el.type === 'text' && el.fontSize && out.fontSize !== el.fontSize)
          scaleRunSizes(out, out.fontSize / el.fontSize, 1)
        if (bp !== 'desktop') out.text = softText(el)
      }
      if (out.type === 'group' && el.type === 'group') {
        if (el.scaleContent && el.width) {
          out.drawScale = b.width / el.width
          out.children = el.children
        } else out.children = visit(el.children, b.x, b.y)
      }
      return out
    })
  return { ...page, elements: visit(page.elements, 0, 0) }
}
