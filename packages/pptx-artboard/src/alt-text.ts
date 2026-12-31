// SPDX-License-Identifier: Apache-2.0
// The alternative text of pictures, charts, groups and clips (docs/spec/document-accessibility.md, Part D).
import type { CanvasElement } from '@gladoffice/artboard/model'
import { withShapeAlt } from '@gladoffice/pptx-engine'

/** What of `el.alt` its shape's label takes: an equation has its LaTeX there, and a frame without a
 * picture its mark. A clip has one only when it stands for a living picture (living-photo.md, 5). */
export const altOf = (el: CanvasElement): string | undefined =>
  (el.type === 'image' && !el.equation && el.src) ||
  el.type === 'chart' ||
  el.type === 'group' ||
  el.type === 'media'
    ? el.alt
    : el.type === 'media'
      ? (el as { alt?: string }).alt
      : undefined

/** The XML of a shape with the alternative text of `el`, where it is another than `was` had. */
export function withAlt(xml: string, el: CanvasElement, was?: CanvasElement): string {
  const alt = altOf(el)
  return alt === (was && altOf(was)) ? xml : withShapeAlt(xml, alt)
}
