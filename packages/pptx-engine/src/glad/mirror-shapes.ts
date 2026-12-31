// SPDX-License-Identifier: Apache-2.0
import { rtlParagraphs } from '@gladoffice/platform/text-direction'
import { dgmRightToLeft } from '../dgm-direction'
import type { SlideElement } from '../types'

const SIDES: Record<string, 'left' | 'right'> = { left: 'right', right: 'left' }

/** SmartArt laid out from its data for want of a drawing, `cx` wide: its paragraphs in the
 * direction of their letters, and the mirror image when the data says it runs from the right.
 * Text stays as it reads, at the other side. */
export function inDiagramDirection(
  shapes: SlideElement[],
  dataXml: string,
  cx: number,
): SlideElement[] {
  const reversed = dgmRightToLeft(dataXml)
  for (const { transform: t, ...el } of shapes) {
    const paragraphs = 'text' in el ? (el.text?.paragraphs ?? []) : []
    const rtl = rtlParagraphs(paragraphs.map((p) => p.runs.map((r) => r.text).join('')))
    paragraphs.forEach((p, i) => {
      if (rtl[i]) p.rtl = true
      if (reversed && p.align) p.align = SIDES[p.align] ?? p.align
    })
    if (!reversed) continue
    t.offset.x = cx - t.offset.x - t.offset.cx
    // a picture keeps its orientation: a logo must still read
    if ('fill' in el && el.fill?.type === 'image') continue
    t.rot = -t.rot
    t.flipH = !t.flipH
  }
  return shapes
}
