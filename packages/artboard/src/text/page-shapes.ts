// SPDX-License-Identifier: Apache-2.0
/** Convert to outlines in the app: the lines as the page breaks them, the fonts an export carries. */
import { measureTextLines } from '../export/measureText'
import { collectFonts } from '../fonts/embed'
import { outliner } from '../fonts/glyph-outlines'
import { loadTextFonts } from '../keep/measure'
import type { Page, TextElement } from '../types'
import { textShapes } from './text-shapes'

export async function pageShapes(el: TextElement) {
  // the reader of fonts sees a page: only its elements count
  const page = { elements: [el] } as unknown as Page
  const [{ fonts }] = await Promise.all([collectFonts([page]), loadTextFonts([page])])
  const lines = measureTextLines(el)
  // a list's picture markers
  if (lines.some((line) => line.segments.some((s) => s.image)))
    return { missing: 'picture bullets' }
  return textShapes(el, lines, await outliner(fonts))
}
