// SPDX-License-Identifier: Apache-2.0
// Boxes that hold a PowerPoint equation (docs/spec/pptx-mapping.md, Import).
import type { PictureElement, SlideElement } from '@gladoffice/pptx-engine'

/** PowerPoint keeps a picture of a box with an equation beside the box itself. A design cannot
 * draw an equation, so a box with nothing else is shown as that picture; one with words too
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
    // the picture reaches out of the box by negative insets: a crop says the same
    const rect = /<a:fillRect\b[^>]*>/.exec(fallback)?.[0] ?? ''
    const out = (side: string) =>
      Math.max(0, -Number(new RegExp(`\\s${side}="(-?\\d+)"`).exec(rect)?.[1] ?? 0) / 1e5)
    const [l, t, r, b] = [out('l'), out('t'), out('r'), out('b')]
    const [w, h] = [1 + l + r, 1 + t + b]
    const { id, nvId, name, descr, anchor, transform, stroke } = el
    const picture: PictureElement = {
      ...{ type: 'picture', id, anchor, transform, mediaRef },
      ...{ nvId, name, descr, stroke },
      srcRect: { l: l / w, t: t / h, r: r / w, b: b / h },
    }
    return picture
  })
}
