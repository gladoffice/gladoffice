// SPDX-License-Identifier: Apache-2.0
// The prompt box's size and token estimate (docs/spec/styles-site.md, Prompt, Size). No
// tokenizer ships: the text is split into runs as a byte-pair tokenizer's pre-splitter does,
// each run costs a fixed part plus a part per character for its script, and the sum is scaled
// for the prompt's language. The constants were fitted once, offline, against o200k_base on the
// site's own prompts in all 21 languages.

const THAI = String.raw`\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}`
const ABJAD = String.raw`\p{Script=Arabic}\p{Script=Hebrew}`
const INDIC = ['Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Tamil', 'Telugu', 'Kannada']
  .concat(['Malayalam', 'Sinhala'])
  .map((script) => String.raw`\p{Script=${script}}`)
  .join('')

/** One alternative per kind of run, in the order of COST below. */
const RUN = new RegExp(
  [
    String.raw`(\p{Script=Han}+)`,
    String.raw`([\p{Script=Hiragana}\p{Script=Katakana}ー]+)`,
    String.raw`(\p{Script=Hangul}+)`,
    String.raw`([${THAI}][${THAI}\p{M}]*)`,
    String.raw`([${ABJAD}][${ABJAD}\p{M}]*)`,
    String.raw`([${INDIC}][${INDIC}\p{M}]*)`,
    String.raw`([A-Za-z]+(?![\p{L}\p{M}]))`,
    String.raw`([\p{L}\p{M}]+)`,
    String.raw`(\p{N}+)`,
    String.raw`([^\s\p{L}\p{M}\p{N}]+)`,
    String.raw`(\s*\n\s*)`,
  ].join('|'),
  'gu',
)

/** [per run, per character] for each alternative of RUN; digits are priced apart */
const COST: readonly (readonly [number, number])[] = [
  [0.65, 0.685], // Han
  [0.28, 0.6], // kana
  [0.45, 0.6], // Hangul
  [0.59, 0.4], // Thai, Lao, Khmer, Burmese
  [0.22, 0.374], // Arabic, Hebrew
  [0, 0.414], // Indic scripts
  [0.625, 0.142], // ASCII words
  [0.33, 0.267], // other Latin, Cyrillic, Greek and the rest
  [0, 0], // digits: a token per three
  [0.787, 0.15], // punctuation and symbols
  [0.28, 0], // a line break
]
const DIGITS = 8

/**
 * The prompt language's own correction: scripts alone cannot tell how well a tokenizer knows a
 * language's words (an Italian or Polish word splits into more pieces than an English one of
 * the same length), so the script estimate is scaled by the ratio measured on that language's
 * prompts. A language not listed keeps the script estimate.
 */
const LANG_FACTOR: Readonly<Record<string, number>> = {
  ar: 0.964,
  cs: 1.232,
  de: 1.003,
  en: 0.886,
  es: 0.956,
  fr: 0.965,
  he: 1.096,
  hi: 1.012,
  id: 1.042,
  it: 1.093,
  ja: 1.003,
  ko: 1.095,
  ms: 1.081,
  nl: 1.027,
  pl: 1.236,
  pt: 0.964,
  ru: 0.983,
  th: 1.046,
  vi: 1.044,
  zh: 1.103,
  'zh-TW': 1.232,
}

/**
 * An estimate of the tokens an AI model reads for `text`, written mostly in `lang` (within a few
 * per cent of o200k_base on the site's prompts; other tokenizers differ, by script most of all).
 */
export function estimateTokens(text: string, lang?: string): number {
  let tokens = 0
  for (const match of text.matchAll(RUN)) {
    const kind = match.findIndex((group, i) => i > 0 && group !== undefined) - 1
    const length = match[0].length
    if (kind === DIGITS) tokens += Math.ceil(length / 3)
    else tokens += COST[kind]![0] + COST[kind]![1] * length
  }
  return Math.round(tokens * (LANG_FACTOR[lang ?? ''] ?? 1))
}

/** the size of `text` in UTF-8 bytes, without encoding it */
export function utf8Bytes(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code < 0xdc00 && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      bytes += 4 // a surrogate pair: one code point beyond the BMP
      i++
    } else bytes += 3
  }
  return bytes
}

/** an estimate shown no more precisely than it is: exact below 100, then to 10, then to 100 */
const rounded = (n: number) =>
  n < 100 ? n : n < 1000 ? Math.round(n / 10) * 10 : Math.round(n / 100) * 100

/**
 * `template` (`promptSize`, "{size} KB · ≈ {tokens} tokens") filled for `text`, written in
 * `textLang`, with the numbers in the page's language `lang`
 */
export function promptSizeLabel(
  text: string,
  textLang: string,
  lang: string,
  template: string,
): string {
  const size = new Intl.NumberFormat(lang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(utf8Bytes(text) / 1024)
  const tokens = new Intl.NumberFormat(lang).format(rounded(estimateTokens(text, textLang)))
  return template.replace('{size}', size).replace('{tokens}', tokens)
}
