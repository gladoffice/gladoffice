// SPDX-License-Identifier: Apache-2.0
// The Header and Footer boxes in a .pptx (docs/spec/pptx-mapping.md, Header and Footer boxes).

import { elementSpid } from '../animation'
import type { HeaderFooterOptions } from '../headerfooter'
import type { SlideElement } from '../types'

const NAMES = {
  date: 'Header and Footer Date',
  text: 'Header and Footer Text',
  number: 'Header and Footer Slide Number',
}
type FooterBox = keyof typeof NAMES

/** The name that marks the shape `spid` as a Header and Footer box. */
export const footerBoxName = (box: FooterBox, spid: number) => `${NAMES[box]} ${spid}`

export const footerBoxOf = (name = ''): FooterBox | undefined =>
  (Object.keys(NAMES) as FooterBox[]).find(
    (box) => name.replace(/ \d+$/, ' #') === `${NAMES[box]} #`,
  )

export function requestedFooter(el: SlideElement, settings: HeaderFooterOptions) {
  let slot = el.placeholder
  if (!slot && el.type === 'text' && el.txBox) {
    const box = footerBoxOf(el.name)
    if (box && el.name === footerBoxName(box, elementSpid(el)!))
      slot = { text: 'ftr', date: 'dt', number: 'sldNum' }[box]
  }
  if (slot === 'ftr' && settings.footer !== undefined) return slot
  if (slot === 'dt' && settings.date !== undefined) return slot
  if (slot === 'sldNum' && settings.slideNum !== undefined) return slot
}
