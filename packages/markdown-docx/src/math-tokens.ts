// SPDX-License-Identifier: Apache-2.0
// The `$…$` and `$$…$$` tokenizers of the Code & Text Markdown preview, without their
// KaTeX renderers: the preview's worker lexes with them, the page renders the tokens.
import type { TokenizerExtension } from 'marked'
import {
  blockMathStart,
  matchBlockMath,
  matchInlineMath,
  strictInlineMathStart,
} from './math-syntax'

export const mathTokenizers: TokenizerExtension[] = [
  {
    name: 'blockMath',
    level: 'block',
    start: (src: string) => {
      const at = blockMathStart(src)
      return at < 0 ? undefined : at
    },
    tokenizer(src: string) {
      const match = matchBlockMath(src)
      if (match) return { type: 'blockMath', raw: match.raw, text: match.latex }
      return undefined
    },
  },
  {
    name: 'inlineMath',
    level: 'inline',
    start: (src: string) => {
      const at = strictInlineMathStart(src)
      return at < 0 ? undefined : at
    },
    tokenizer(src: string) {
      const match = matchInlineMath(src)
      if (match) return { type: 'inlineMath', raw: match.raw, text: match.latex }
      return undefined
    },
  },
]
