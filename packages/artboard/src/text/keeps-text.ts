// SPDX-License-Identifier: Apache-2.0
import type { TextElement } from '../types'
import { resolveStyle, textParagraphs } from './runs'

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u
const LTR = /[\p{L}\p{N}]/gu

/** the text has right-to-left letters and no others, nor figures: its line runs one way */
export const runsLeft = (text: string) =>
  RTL.test(text) && (text.match(LTR) ?? []).every((c) => RTL.test(c))

/** why the text box stays text, or null */
export function keepsText(el: TextElement): string | null {
  if (!el.text.trim()) return 'it is empty'
  if (el.calc || el.field) return 'its text is worked out, not typed'
  if (el.warp || el.vertical) return 'warped and vertical text has no outlines yet'
  const paragraphs = textParagraphs(el)
  if (paragraphs.some((p) => (p.align ?? el.align) === 'justify'))
    return 'justified text has no outlines yet: align it left first'
  for (const run of paragraphs.flatMap((p) => p.runs)) {
    const s = resolveStyle(el, run)
    if (s.underline || s.strike || s.highlight || s.baseline !== 'none')
      return 'underlined, struck, highlighted, raised or lowered text has no outlines yet'
  }
  const { text } = el
  if (RTL.test(text) && !runsLeft(text))
    return 'text that mixes writing directions has no outlines yet'
  return null
}
