// SPDX-License-Identifier: Apache-2.0
// A page's description for search engines (docs/spec/architecture.md, Site metadata › Head
// audit). No imports: the pages use it, and plain Node runs it for tools/site-head-audit.mjs.

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]/u
const MARK = /\p{Mn}/u
/** a text's width in Latin letters: an East Asian character is two, a combining mark none */
export const textWidth = (text: string) =>
  [...text].reduce((n, c) => n + (MARK.test(c) ? 0 : WIDE.test(c) ? 2 : 1), 0)

/** about what a results page shows of a description before it cuts it */
export const SHOWN_WIDTH = 170

/** The sentences of `text` that a results page shows whole, at least the first. */
export function metaDescription(text: string, lang: string): string {
  let out = ''
  for (const { segment } of new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(text)) {
    if (out && textWidth((out + segment).trim()) > SHOWN_WIDTH) break
    out += segment
  }
  // Thai writes no full stop, so a whole text may be one sentence: cut at its phrases' spaces
  if (lang === 'th' && textWidth(out.trim()) > SHOWN_WIDTH) {
    const phrases = out.trim().split(/\s+/)
    while (phrases.length > 1 && textWidth(phrases.join(' ')) >= SHOWN_WIDTH) phrases.pop()
    return `${phrases.join(' ')}…`
  }
  return out.trim()
}
