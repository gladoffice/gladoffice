// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.

/**
 * strong RTL (UAX#9 R/AL) scripts: Hebrew, Arabic, Syriac, Thaana, NKo, Samaritan, Mandaic;
 * U+0640, the sign that lengthens an Arabic letter, belongs to several of them and so to none
 */
export const RTL_CHAR =
  /[\u0640\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}]/u
export const LETTER = /\p{L}/u

/**
 * Direction of the first strong directional character (dir="auto" semantics),
 * or null if none. Only letters decide: digits, combining marks, format
 * controls and punctuation (including script-Arabic marks like the Arabic
 * comma, which are bidi-neutral despite their script) are all weak.
 */
export function firstStrongDir(text: string): 'ltr' | 'rtl' | null {
  for (const ch of text) {
    if (!LETTER.test(ch)) continue
    return RTL_CHAR.test(ch) ? 'rtl' : 'ltr'
  }
  return null
}

/** Which paragraphs of a text run from right to left: by their own first letter, one without
 * letters (a number) by the text's. */
export function rtlParagraphs(paragraphs: readonly string[]): boolean[] {
  const whole = firstStrongDir(paragraphs.join('\n'))
  return paragraphs.map((text) => (firstStrongDir(text) ?? whole) === 'rtl')
}
