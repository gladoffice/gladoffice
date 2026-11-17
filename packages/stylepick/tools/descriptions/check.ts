// SPDX-License-Identifier: Apache-2.0
/** Mechanical checks of a style description (docs/spec/stylepick.md 7.2). Build-time only. */
import { cjkSpacing, jaQuotes, zhQuotes } from '../../../../tools/cjk-typography.mjs'
import type { DescriptionLang } from '../../src/picker/descriptions'

const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯]/
/** sentence ends: . ! ? followed by a space or the end; abbreviations such as "c." do not end one */
const sentences = (text: string) =>
  text
    .replace(/\b(c|ca|e\.g|i\.e|St|Mt|vs|etc)\./g, '$1')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .filter((s) => s.trim()).length

/** Length of a translation relative to the English text, per script (characters). */
const RATIO: Record<Exclude<DescriptionLang, 'en'>, [number, number]> = {
  zh: [0.15, 0.6],
  ja: [0.2, 0.75],
  ko: [0.25, 0.8],
  fr: [0.8, 1.7],
  de: [0.8, 1.7],
  es: [0.8, 1.7],
  pt: [0.8, 1.7],
  it: [0.8, 1.7],
  ru: [0.62, 1.68],
  ar: [0.52, 1.41],
  hi: [0.58, 1.58],
  id: [0.6, 1.64],
  vi: [0.58, 1.58],
  th: [0.5, 1.36],
  nl: [0.64, 1.74],
  pl: [0.63, 1.72],
  cs: [0.61, 1.67],
  ms: [0.61, 1.67],
  he: [0.49, 1.33],
}

/** Problems with one description; an empty list when it passes. */
export function checkDescription(lang: DescriptionLang, text: string, en?: string): string[] {
  const out: string[] = []
  if (!text.trim()) return ['empty']
  if (/[\n\r\t]/.test(text)) out.push('line break or tab')
  if (/[{}<>]|\$\{|\*\*|`/.test(text)) out.push('markup or placeholder characters')
  if (/ {2}/.test(text)) out.push('double space')
  if (text !== text.trim()) out.push('leading or trailing space')
  if (/GladOffice/i.test(text) && !(en && /GladOffice/.test(en))) out.push('names GladOffice')
  if (lang === 'en') {
    const n = sentences(text)
    if (n < 2 || n > 3) out.push(`${n} sentence(s), want 2-3`)
    if (text.length < 140 || text.length > 460) out.push(`${text.length} characters, want 140-460`)
    if (CJK.test(text)) out.push('CJK characters in English')
    if (/!/.test(text)) out.push('exclamation mark')
    if (/\b(you|your)\b/i.test(text)) out.push('second person')
    if (/\b(stunning|elevate|perfect for|must-have|breathtaking)\b/i.test(text))
      out.push('marketing words')
    return out
  }
  if (en && text === en) out.push('same as English')
  if (en) {
    const r = text.length / en.length
    const [lo, hi] = RATIO[lang]
    if (r < lo || r > hi) out.push(`length ${r.toFixed(2)} of English, want ${lo}-${hi}`)
  }
  if ((lang === 'zh' || lang === 'ja' || lang === 'ko') && !CJK.test(text)) out.push('no CJK text')
  if (lang === 'zh' || lang === 'ja') {
    const fixed = lang === 'zh' ? zhQuotes(cjkSpacing(text)) : jaQuotes(cjkSpacing(text))
    if (fixed !== text) out.push('CJK typography (spacing or quotation marks)')
  }
  if (lang === 'fr' && /[^\u00a0\u202f][:;!?](\s|$)/.test(text.replace(/https?:\S+/g, '')))
    out.push('French: no non-breaking space before : ; ! ?')
  return out
}
