// SPDX-License-Identifier: Apache-2.0
// Boxes that hold a PowerPoint equation (docs/spec/pptx-mapping.md, Import).
import type { SlideElement } from '@gladoffice/pptx-engine'

/** PowerPoint keeps a picture of a box with an equation beside the box itself. A design cannot
 * draw an equation, so a box with nothing else is filled with that picture; one with words too
 * stays text, its equation on one line. `media` finds a picture by its relationship id. */
export function equationPictures(
  els: SlideElement[],
  media: (rId: string) => string | undefined,
): SlideElement[] {
  return els.map((el): SlideElement => {
    if (el.type === 'group') return { ...el, children: equationPictures(el.children, media) }
    if ((el.type !== 'text' && el.type !== 'shape') || !el.mathChoice) return el
    if (el.text?.paragraphs.some((p) => p.runs.some((r) => !r.rawXml && r.text.trim()))) return el
    const fallback = el.anchor.originalXml.split('<mc:Fallback')[1] ?? ''
    const mediaRef = media(/<a:blip\b[^>]*\br:embed="([^"]+)"/.exec(fallback)?.[1] ?? '')
    if (!mediaRef) return el
    return { ...el, type: 'shape', text: undefined, fill: { type: 'image', mediaRef } }
  })
}
