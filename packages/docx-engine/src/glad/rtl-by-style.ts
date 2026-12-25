// SPDX-License-Identifier: Apache-2.0
import { defaultParagraphStyleId } from '../patch'
import type { GeneratedBlock, ParsedDoc } from '../types'

type Styles = Pick<ParsedDoc, 'styles' | 'numbering' | 'docDefaults'>

/** the direction a paragraph of the file takes from its list level or style */
export const rtlByStyle =
  ({ styles, numbering, docDefaults }: Styles) =>
  (styleId?: string, list?: GeneratedBlock['list']): boolean =>
    (list && numbering.get(list.numId)?.levels[list.ilvl]?.bidi) ??
    styles.get(styleId ?? defaultParagraphStyleId(styles) ?? '')?.display?.bidi ??
    docDefaults?.bidi ??
    false
