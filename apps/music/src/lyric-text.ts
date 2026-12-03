// SPDX-License-Identifier: Apache-2.0
/**
 * The text each lyric syllable is drawn with (docs/spec/music/score-model.md, Right-to-left
 * lyrics): time runs left to right, but a Hebrew, Arabic or Persian syllable reads right to
 * left, gets no hyphen, and an Arabic-script word split over notes keeps its joined letters
 * through tatweels added here, never stored.
 */

export const TATWEEL = '\u{640}'
const RTL_LETTER =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u
const ARABIC_LETTER = /^(?=\p{L})\p{Script=Arabic}$/u
/** Arabic-script letters that join only the letter before them (Unicode Joining_Type R). */
const RIGHT_JOINING =
  /[\u{622}-\u{625}\u{627}\u{629}\u{62F}-\u{632}\u{648}\u{671}-\u{673}\u{675}-\u{677}\u{688}-\u{699}\u{6C0}\u{6C3}-\u{6CB}\u{6CD}\u{6CF}\u{6D2}\u{6D3}\u{6D5}\u{6EE}\u{6EF}\u{759}-\u{75B}\u{76B}\u{76C}\u{771}\u{773}\u{774}\u{778}\u{779}]/u
/** Arabic-script letters that join neither side (Joining_Type U). */
const NON_JOINING = /[\u{621}\u{674}]/u

/** Whether the text's first strong letter is right to left (digits and signs are weak). */
export function isRtlText(text: string): boolean {
  // the tatweel is a letter of the Common script: it says nothing about direction
  const first = /[^\P{L}\u{640}]/u.exec(text)?.[0]
  return !!first && RTL_LETTER.test(first)
}

/** The last and first letters, past combining marks (vowel signs, shadda). */
const lastLetter = (text: string) => [...text.replace(/\p{M}+$/u, '')].at(-1) ?? ''
const firstLetter = (text: string) => [...text].find((c) => !/\p{M}/u.test(c)) ?? ''
/** Joins the letter after it: a dual-joining Arabic-script letter, or a typed tatweel. */
const joinsNext = (c: string) =>
  c === TATWEEL || (ARABIC_LETTER.test(c) && !RIGHT_JOINING.test(c) && !NON_JOINING.test(c))
/** Joins the letter before it: any Arabic-script letter but a non-joining one. */
const joinsPrevious = (c: string) =>
  c === TATWEEL || (ARABIC_LETTER.test(c) && !NON_JOINING.test(c))

export interface LyricSyllable {
  text: string
  syllabic?: 'begin' | 'middle' | 'end'
}
export interface DrawnSyllable {
  /** the text to draw, with joining tatweels */
  text: string
  /** drawn right to left */
  rtl: boolean
  /** a hyphen follows it */
  hyphen: boolean
}

/**
 * A verse's syllables on one line, in time order, as drawn. A continued word at the line's
 * end (no syllable after it) or a word's end at its start (none before) joins on its own
 * side only.
 */
export function drawnSyllables(syllables: readonly LyricSyllable[]): DrawnSyllable[] {
  const continues = (s: LyricSyllable | undefined) =>
    s?.syllabic === 'begin' || s?.syllabic === 'middle'
  return syllables.map((syllable, i) => {
    const before = syllables[i - 1]
    const after = syllables[i + 1]
    const rtl = isRtlText(syllable.text)
    let text = syllable.text
    const first = firstLetter(text)
    const last = lastLetter(text)
    // joined to the syllable before: it continued into this one and its last letter joins on
    const joinedBefore =
      i === 0
        ? (syllable.syllabic === 'middle' || syllable.syllabic === 'end') &&
          ARABIC_LETTER.test(first) &&
          joinsPrevious(first)
        : continues(before) &&
          ARABIC_LETTER.test(first) &&
          joinsPrevious(first) &&
          joinsNext(lastLetter(before!.text))
    const joinedAfter =
      continues(syllable) &&
      ARABIC_LETTER.test(last) &&
      joinsNext(last) &&
      (!after ||
        (ARABIC_LETTER.test(firstLetter(after.text)) && joinsPrevious(firstLetter(after.text))))
    if (joinedBefore && first !== TATWEEL) text = TATWEEL + text
    if (joinedAfter && last !== TATWEEL) text += TATWEEL
    return { text, rtl, hyphen: continues(syllable) && !rtl }
  })
}
