// SPDX-License-Identifier: Apache-2.0
/**
 * What the Chinese and English G2P return (docs/spec/tts.md, 2-4): the input as a list of
 * words and marks, each with its phonemes in Kokoro's symbols and its span in the input, so
 * that word times (src/timing.ts) and captions can show the text as the user wrote it
 * ("$1.2 million", a year written in digits) while the model reads its phonemes.
 */
export interface PhonemeWord {
  /** the original text of this word or mark, exactly `input.slice(start, end)` */
  text: string
  /** UTF-16 offsets into the input */
  start: number
  end: number
  /** its phonemes in Kokoro's symbols; '' when nothing is spoken */
  phonemes: string
  /** what follows it in the phoneme string: '' (nothing), ' ' or '/' (between Chinese words) */
  join: '' | ' ' | '/'
  /** a punctuation mark: spoken as a pause, part of no word's time */
  punct?: boolean
}

/** the phoneme string the model reads, exactly as misaki would write it */
export const phonemeString = (words: readonly PhonemeWord[]): string =>
  words
    .map((word) => word.phonemes + word.join)
    .join('')
    .trim()

/** an English G2P, handed to the Chinese one for Latin-script runs inside Chinese text */
export type EnglishG2P = (text: string) => PhonemeWord[]
