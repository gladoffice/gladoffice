// SPDX-License-Identifier: Apache-2.0
// The copies of an element a phone shows in a second place: a folding list, the call-to-action
// bar (docs/spec/auto-layout.md, Mobile patterns).
import type { ColorScheme } from '../../types'
import { contrastRatio } from '../../utils/color'
import { shownSet } from '../../utils/scheme'
import { SCHEME_KEPT, type OtherColour } from './scheme'

/** a menu's links and the bar's label need this contrast with their ground (WCAG AA, body text) */
export const MENU_CONTRAST = 4.5

/** the ink of black and white that reads better on `bg` */
export const inkOn = (bg: string) =>
  contrastRatio('#111111', bg) >= contrastRatio('#ffffff', bg) ? '#111111' : '#ffffff'

/** A label without a button left its panel: it takes the ink of the bar's `ground`. */
export function barInk(
  label: HTMLElement,
  ground: string,
  scheme?: { colours: ColorScheme; other: OtherColour },
): void {
  label.classList.add('al-cta-label')
  label.setAttribute('data-scheme-owner', SCHEME_KEPT)
  if (!scheme) return label.style.setProperty('--menu-fg-l', inkOn(ground))
  for (const set of ['light', 'dark'] as const) {
    const bg = set === shownSet(scheme.colours) ? ground : scheme.other(null, false, ground)
    const { text, ground: paper } = scheme.colours[set]
    const own = contrastRatio(text, bg)
    const ink = own >= MENU_CONTRAST || own >= contrastRatio(paper, bg) ? text : paper
    label.style.setProperty(`--menu-fg-${set[0]}`, ink)
  }
}

/**
 * A copy of an element node for a second place: no id, in the flow, as wide as it can be. The
 * schemes still write its colours as the element's own (schemeMarkup).
 */
export function strip(n: HTMLElement): HTMLElement {
  for (const e of [n, ...Array.from(n.querySelectorAll<HTMLElement>('[data-el-id],[id]'))]) {
    const id = e.getAttribute('data-el-id')
    if (id && !e.hasAttribute('data-scheme-owner')) e.setAttribute('data-scheme-owner', id)
    e.removeAttribute('data-el-id')
    e.removeAttribute('id')
  }
  n.style.position = 'relative'
  n.style.left = 'auto'
  n.style.top = 'auto'
  n.style.margin = '0'
  n.style.width = 'auto'
  n.style.maxWidth = '100%'
  return n
}
