// SPDX-License-Identifier: Apache-2.0
// A cue's timed words found in its text (docs/spec/video.md, 10, Word-timed captions): words from
// speech carry other marks than the text, or none, so only letters are compared.

/** what is left out where a text and its words are compared: spaces and punctuation */
const SKIPPED = /[\s\p{P}]/u

export const letters = (text: string): string =>
  [...text].filter((ch) => !SKIPPED.test(ch)).join('')

/** the index in `text` right after the letters that `words` spell, counted from `from` */
export function afterLetters(text: string, words: string, from = 0): number {
  let need = [...letters(words)].length
  let at = from
  while (need > 0 && at < text.length) {
    const ch = String.fromCodePoint(text.codePointAt(at)!)
    if (!SKIPPED.test(ch)) need--
    at += ch.length
  }
  return at
}
