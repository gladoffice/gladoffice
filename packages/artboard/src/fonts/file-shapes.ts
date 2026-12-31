// SPDX-License-Identifier: Apache-2.0
/** Convert to outlines without a page (the CLI): the lines as `layouter` breaks them. */
import type { TextLayouter } from '../agent/critic-types'
import type { OutlineMaker } from '../agent/outline-ops'
import { laidLines, textShapes } from '../text/text-shapes'
import type { EmbeddedFont } from './embed'
import { outliner } from './glyph-outlines'

export const fileShapes =
  (fonts: EmbeddedFont[], layouter: TextLayouter): OutlineMaker =>
  async (el) => {
    const outline = await outliner(fonts)
    const lines = await laidLines(el, layouter, outline)
    if (!lines) return { why: 'lists, columns and mixed sizes are laid out in the app only' }
    return textShapes(el, lines, outline)
  }
