// SPDX-License-Identifier: Apache-2.0
// The colours of a new form control and a new text on the fill behind them
// (editors/website-app.md, Form controls; editors/design-editing.md, PowerPoint and Canva habits).
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { NEW_TEXT_COLOR } from '../utils/factory'
import { contrastRatio, firstColour, parseColor } from '../utils/color'
import { backdropOf, placedElements, shownSet } from '../utils/scheme'

/** body text, WCAG AA */
const READS = 4.5

/**
 * What a text in `color` needs on the plain fill behind the element: undefined where it reads
 * there, else that fill and the first of the scheme's text, ground, surface and primary, then
 * near-black and white, that reads. Role colours keep the element in step when the export
 * swaps light and dark.
 */
function inkOver(
  doc: ArtboardDocument,
  page: Page,
  id: string,
  color: string,
): { ink: string; ground: string } | undefined {
  const placed = placedElements(page.elements)
  const at = placed.findIndex((p) => p.el.id === id)
  if (at < 0) return
  const under = backdropOf(placed, at)
  const fill = under?.type === 'shape' && !under.fillImage ? firstColour(under.fill) : ''
  const ground = [fill, page.background].find(
    (c): c is string => typeof c === 'string' && parseColor(c)?.a === 1,
  )
  if (!ground || contrastRatio(color, ground) >= READS) return
  const s = doc.colorScheme?.[shownSet(doc.colorScheme)]
  const inks = [s?.text, s?.ground, s?.surface, s?.primary, NEW_TEXT_COLOR, '#ffffff'].filter(
    (c): c is string => !!c && !!parseColor(c),
  )
  const ink =
    inks.find((c) => contrastRatio(c, ground) >= READS) ??
    inks.reduce((a, b) => (contrastRatio(b, ground) > contrastRatio(a, ground) ? b : a))
  return { ink, ground }
}

/**
 * The factory's dark-on-white look is kept where its text reads on what lies behind the
 * control. Elsewhere (a dark band) the label takes the ink that reads there, the field is
 * filled with the backdrop and outlined in the label's colour, and a button swaps the two.
 */
export function fitFormColours(doc: ArtboardDocument, page: Page, id: string): void {
  const el = placedElements(page.elements).find((p) => p.el.id === id)?.el
  if (el?.type !== 'form') return
  const fit = inkOver(doc, page, id, el.color)
  if (!fit) return
  const { ink, ground } = fit
  if (el.control === 'button') Object.assign(el, { color: ground, fill: ink, stroke: ink })
  else Object.assign(el, { color: ink, fill: ground, stroke: ink })
}

/** a text about to be placed on `page` in the factory's own colour takes one that reads there */
export function fitTextColour<T extends CanvasElement>(
  doc: ArtboardDocument,
  page: Page,
  el: T,
): T {
  if (el.type !== 'text' || el.color !== NEW_TEXT_COLOR || el.backgroundColor) return el
  const placed = { ...page, elements: [...page.elements, el] }
  const fit = inkOver(doc, placed, el.id, el.color)
  return fit ? { ...el, color: fit.ink } : el
}
