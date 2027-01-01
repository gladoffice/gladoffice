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

/** the site's languages that write an ordinal with a full stop ("des 19. Jahrhunderts"), which
 * the segmenter takes for a sentence's end before a capital */
const DOTTED_ORDINALS = ['de', 'cs', 'pl']
const ENDS_IN_ORDINAL = /(?<!\d)\d{1,2}\.\s+$/

function sentences(text: string, lang: string): string[] {
  const out: string[] = []
  for (const { segment } of new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(text)) {
    if (DOTTED_ORDINALS.includes(lang) && ENDS_IN_ORDINAL.test(out.at(-1) ?? ''))
      out[out.length - 1] += segment
    else out.push(segment)
  }
  return out
}

/** `text` and `note` as a sentence after it, with the full stop the text's language writes */
export function withNote(text: string, note: string): string {
  if (!note) return text
  if (text.endsWith('。')) return `${text}${note}。`
  return `${text} ${note}${text.endsWith('।') ? '।' : '.'}`
}

/** The sentences of `text` that a results page shows whole, at least the first, then `note`
 * (a list's page number), which is never cut: without it a list's pages read alike. */
export function metaDescription(text: string, lang: string, note = ''): string {
  const width = (part: string) => textWidth(withNote(part.trim(), note))
  let out = ''
  for (const sentence of sentences(text, lang)) {
    if (out && width(out + sentence) > SHOWN_WIDTH) break
    out += sentence
  }
  out = out.trim()
  // Thai writes no full stop, so a whole text may be one sentence: cut at its phrases' spaces
  if (lang === 'th' && width(out) > SHOWN_WIDTH) {
    const phrases = out.split(/\s+/)
    while (phrases.length > 1 && width(phrases.join(' ')) >= SHOWN_WIDTH) phrases.pop()
    out = `${phrases.join(' ')}…`
  }
  return withNote(out, note)
}
