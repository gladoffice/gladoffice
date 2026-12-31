// SPDX-License-Identifier: Apache-2.0
// What a shaper needs told of a text drawn from a merged hosted face (docs/spec/fonts.md): the
// command line's text and the font finder share it.

/** the scripts shaped with rules of their own (reordering, clusters), left to right */
export const SHAPED = [
  'Devanagari',
  'Bengali',
  'Gurmukhi',
  'Gujarati',
  'Oriya',
  'Tamil',
  'Telugu',
  'Kannada',
  'Malayalam',
  'Sinhala',
  'Thai',
  'Lao',
  'Tibetan',
  'Myanmar',
  'Khmer',
].map((s) => new RegExp(`\\p{Script=${s}}`, 'u'))

const RTL_NAMES = ['Hebrew', 'Arabic', 'Syriac', 'Thaana', 'Nko', 'Adlam'].map(
  (s) => `\\p{Script=${s}}`,
)
export const RTL_SCRIPTS = RTL_NAMES.map((s) => new RegExp(s, 'u'))
const RTL = `[${RTL_NAMES.join('')}]`
const RTL_LETTER = new RegExp(RTL, 'u')
// a letter of no script (Arabic's tatweel) takes its neighbours' direction
const LTR = `(?:(?!${RTL})(?!\\p{Script=Common})\\p{L})`
/** a right-to-left stretch: from a right-to-left letter to the last one, digit or mark before a left-to-right letter */
export const RIGHT_TO_LEFT = new RegExp(
  `${RTL}(?:(?:(?!${LTR})[^])*(?:${RTL}|\\p{Nd}|\\p{M}))?`,
  'gu',
)

/**
 * The characters a face is cut to for `text`: the space too, whose slice gives the face's
 * metrics when the text is all fallback; and the parts the shaper splits a two-part vowel sign
 * into (கொ is ெ and ா, Thai ำ is ํ and า), or it found neither in the cut face and drew a
 * broken syllable.
 */
export const shapingText = (text: string) => `${text} ${text.normalize('NFKD')}`

/**
 * The slices in the order to merge them: the merged face shapes with its first slice's tables,
 * so a script with rules of its own goes first, or "A क्षि" in Noto Sans Devanagari drew the
 * conjunct with the Latin slice's, and "Hi مرحبا" its Arabic unjoined.
 */
export function shapedFirst<T extends { text: string }>(slices: readonly T[]): T[] {
  const shaped = (f: T) => [...SHAPED, RTL_LETTER].some((re) => re.test(f.text))
  return [...slices].sort((a, b) => +shaped(b) - +shaped(a))
}

const OWN_RULES = new RegExp(
  `(${RIGHT_TO_LEFT.source}|[${SHAPED.map((re) => re.source).join('')}][${SHAPED.map((re) => re.source).join('')}\\p{M}\\u200c\\u200d]*)`,
  'u',
)
/** `text` cut where a script with rules of its own starts or ends, for a shaper that takes one script at a time */
export const scriptRuns = (text: string) => text.split(OWN_RULES).filter(Boolean)
