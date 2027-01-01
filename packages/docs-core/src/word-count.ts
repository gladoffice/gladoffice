// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Word-parity text statistics.
 *
 * Word's CJK rule: Words = Asian characters (counted one by one, punctuation
 * included) + Korean words + non-Asian words (whitespace/punct-delimited). The dialog also
 * reports the two addends separately — Chinese users care about the
 * Asian-character figure.
 */
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

// Han (incl. radicals/compat/ext-B+), kana, bopomofo, CJK symbols
// and punctuation (U+3001 up: the ideographic space stays whitespace),
// fullwidth forms and halfwidth katakana. The surrogate pair covers CJK Extensions B-H
// (U+20000-U+3134F, high surrogates D840-D8BF); it stops at D8BF so emoji
// (D83C-D83E high surrogates) and the planes 4-16 private-use area and
// variation selectors supplement (D8C0-DBFF) are never counted as Asian chars.
const ASIAN_RE = /[⺀-⿟、-〿぀-ヿ㄀-ㄯ㇀-ㇿ㐀-䶿一-鿿豈-﫿！-ﾟ￠-￦]|[\uD840-\uD8BF][\uDC00-\uDFFF]/g

const HANGUL_RE = /[ᄀ-ᇿ㄰-㆏가-힯]/

// Latin Extended Additional (Vietnamese, …) plus the space-delimited
// non-Latin scripts Word counts as words: Korean, Greek, Cyrillic, Hebrew, Arabic,
// Armenian, Devanagari, Thai, Lao, Tibetan, Myanmar, Georgian, Khmer.
// Deliberately excludes the ASIAN_RE ranges above (counted char-by-char).
/* eslint-disable no-misleading-character-class -- Thai/Lao etc ranges contain combining marks but are intentional word characters */
const WORD_RE =
  /[A-Za-z0-9ᄀ-ᇿ㄰-㆏가-힯À-ɏͰ-ϿЀ-ӿ֐-׿؀-ۿḀ-ỿ\u0E00-\u0EFF\u1000-\u109F\u10A0-\u10FF\u1780-\u17FF\u0530-\u058F\u0900-\u097F\u0F00-\u0FFF]+(?:['-][A-Za-z0-9ᄀ-ᇿ㄰-㆏가-힯À-ɏͰ-ϿЀ-ӿ֐-׿؀-ۿḀ-ỿ\u0E00-\u0EFF\u1000-\u109F\u10A0-\u10FF\u1780-\u17FF\u0530-\u058F\u0900-\u097F\u0F00-\u0FFF]+)*/g
/* eslint-enable no-misleading-character-class */

export function asianCharCount(text: string): number {
  return (text.match(ASIAN_RE) ?? []).length + words(text).filter(isKorean).length
}

export function nonAsianWordCount(text: string): number {
  return words(text).filter((word) => !isKorean(word)).length
}

const words = (text: string): string[] => text.match(WORD_RE) ?? []
// "Asian characters, Korean words": a name or number with its Korean ending is one Korean word
const isKorean = (word: string): boolean => HANGUL_RE.test(word)

/** Word's Words figure: asian chars + non-asian words */
export function countWords(text: string): number {
  return asianCharCount(text) + nonAsianWordCount(text)
}

export function documentTextForWordCount(doc: ProseMirrorNode): string {
  // ProseMirror textContent skips Tiptap renderText serializers on atomic leaves.
  return doc.textBetween(0, doc.content.size, ' ', (leaf) => {
    if (leaf.type.name === 'docInlineMath') return String(leaf.attrs.text ?? '')
    if (leaf.type.name === 'docRuby' || leaf.type.name === 'docEqLayout')
      return String(leaf.attrs.base ?? '')
    return leaf.type.spec.leafText?.(leaf) ?? ''
  })
}
