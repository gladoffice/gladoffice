// SPDX-License-Identifier: Apache-2.0
// A new form control's colours on the fill behind it (editors/website-app.md, Form controls).
import type { ArtboardDocument, Page } from '../types'
import { contrastRatio, firstColour, parseColor } from '../utils/color'
import { backdropOf, placedElements, shownSet } from '../utils/scheme'

/** body text, WCAG AA */
const READS = 4.5

/**
 * The factory's dark-on-white look is kept where its text reads on what lies behind the
 * control. Elsewhere (a dark band) the label takes the first of the scheme's text, ground,
 * surface and primary, then near-black and white, that reads there, the field is filled
 * with the backdrop and outlined in the label's colour, and a button swaps the two. Role
 * colours keep the control in step when the export swaps light and dark.
 */
export function fitFormColours(doc: ArtboardDocument, page: Page, id: string): void {
  const placed = placedElements(page.elements)
  const at = placed.findIndex((p) => p.el.id === id)
  const el = placed[at]?.el
  if (el?.type !== 'form') return
  const under = backdropOf(placed, at)
  const fill = under?.type === 'shape' && !under.fillImage ? firstColour(under.fill) : ''
  const ground = [fill, page.background].find(
    (c): c is string => typeof c === 'string' && parseColor(c)?.a === 1,
  )
  if (!ground || contrastRatio(el.color, ground) >= READS) return
  const s = doc.colorScheme?.[shownSet(doc.colorScheme)]
  const inks = [s?.text, s?.ground, s?.surface, s?.primary, '#1f232d', '#ffffff'].filter(
    (c): c is string => !!c && !!parseColor(c),
  )
  const ink =
    inks.find((c) => contrastRatio(c, ground) >= READS) ??
    inks.reduce((a, b) => (contrastRatio(b, ground) > contrastRatio(a, ground) ? b : a))
  if (el.control === 'button') Object.assign(el, { color: ground, fill: ink, stroke: ink })
  else Object.assign(el, { color: ink, fill: ground, stroke: ink })
}
