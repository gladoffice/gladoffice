// SPDX-License-Identifier: Apache-2.0
import { dgmRightToLeft } from '../dgm-direction'
import type { SlideElement } from '../types'

const SIDES: Record<string, 'left' | 'right'> = { left: 'right', right: 'left' }

/** SmartArt laid out from its data for want of a drawing, `cx` wide: the mirror image when the
 * data says it runs from the right. Text stays as it reads, at the other side. */
export function inDiagramDirection(
  shapes: SlideElement[],
  dataXml: string,
  cx: number,
): SlideElement[] {
  if (!dgmRightToLeft(dataXml)) return shapes
  for (const { transform: t, ...el } of shapes) {
    t.offset.x = cx - t.offset.x - t.offset.cx
    t.rot = -t.rot
    t.flipH = !t.flipH
    if ('text' in el)
      for (const p of el.text?.paragraphs ?? []) if (p.align) p.align = SIDES[p.align] ?? p.align
  }
  return shapes
}
