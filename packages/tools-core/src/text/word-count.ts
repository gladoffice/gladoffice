// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Word-parity text statistics, of Docs and of the Text tool alike.
 *
 * Word's CJK rule: Words = Asian characters (counted one by one, punctuation
 * included) + Korean words + non-Asian words (whitespace/punct-delimited). The dialog also
 * reports the two addends separately — Chinese users care about the
 * Asian-character figure.
 */

// Han (incl. radicals/compat/ext-B+), kana, bopomofo, CJK symbols
// and punctuation (U+3001 up: the ideographic space stays whitespace),
// fullwidth forms and halfwidth katakana. The surrogate pair covers CJK Extensions B-H
// (U+20000-U+3134F, high surrogates D840-D8BF); it stops at D8BF so emoji
// (D83C-D83E high surrogates) and the planes 4-16 private-use area and
// variation selectors supplement (D8C0-DBFF) are never counted as Asian chars.
const ASIAN_RE =
  /[\u2E80-\u2FDF\u3001-\u303F\u3040-\u30FF\u3100-\u312F\u31C0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF01-\uFF9F\uFFE0-\uFFE6]|[\uD840-\uD8BF][\uDC00-\uDFFF]/g

const HANGUL_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/

// Latin Extended Additional (Vietnamese, …) plus the space-delimited
// non-Latin scripts Word counts as words: Korean, Greek, Cyrillic, Hebrew, Arabic,
// Armenian, Devanagari, Thai, Lao, Tibetan, Myanmar, Georgian, Khmer.
// Deliberately excludes the ASIAN_RE ranges above (counted char-by-char).
const LETTERS =
  '[A-Za-z0-9\\u1100-\\u11FF\\u3130-\\u318F\\uAC00-\\uD7AF\\u00C0-\\u024F\\u0370-\\u03FF\\u0400-\\u04FF\\u0590-\\u05FF\\u0600-\\u06FF\\u1E00-\\u1EFF\\u0E00-\\u0EFF\\u1000-\\u109F\\u10A0-\\u10FF\\u1780-\\u17FF\\u0530-\\u058F\\u0900-\\u097F\\u0F00-\\u0FFF]+'
const WORD_RE = new RegExp(`${LETTERS}(?:['-]${LETTERS})*`, 'g')

export function asianCharCount(text: string): number {
  return (text.match(ASIAN_RE) ?? []).length + words(text).filter(isKorean).length
}

export function nonAsianWordCount(text: string): number {
  let count = 0
  for (const word of words(text))
    if (!isKorean(word)) count += THAI_RE.test(word) ? thaiWords(word) : 1
  return count
}

const words = (text: string): string[] => text.match(WORD_RE) ?? []
// "Asian characters, Korean words": a name or number with its Korean ending is one Korean word
const isKorean = (word: string): boolean => HANGUL_RE.test(word)

// Thai has no space between its words: only a dictionary, the engine's own, tells them apart. Its
// digits are left out: a number is one word in any digits
const THAI_RE = /[\u0E01-\u0E4E]/
let thai: Intl.Segmenter | undefined
function thaiWords(run: string): number {
  thai ??= new Intl.Segmenter('th', { granularity: 'word' })
  let count = 0
  for (const { isWordLike } of thai.segment(run)) if (isWordLike) count++
  return count
}

/** Word's Words figure: asian chars + non-asian words */
export function countWords(text: string): number {
  return asianCharCount(text) + nonAsianWordCount(text)
}
