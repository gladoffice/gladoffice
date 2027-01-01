// SPDX-License-Identifier: Apache-2.0
import { countSentences } from './sentences'
import { asianCharCount, nonAsianWordCount } from './word-count'

export interface TextCounts {
  words: number
  /** with the spaces and line breaks */
  characters: number
  charactersNoSpaces: number
  sentences: number
  paragraphs: number
  lines: number
  /** what silent reading takes, in whole seconds */
  readingSeconds: number
}

/** An adult's silent reading: 238 English words a minute (Brysbaert, 2019), about 500 characters of Chinese. */
const WORDS_A_MINUTE = 238
const ASIAN_A_MINUTE = 500

/** What is read as one character is one: an emoji of several signs, a letter with its accents. */
function characterCount(text: string): number {
  // up to here every character stands alone, and the segmenter takes 0.2 s for a megabyte
  if (!/[\u0300-\uFFFF]/.test(text)) return text.length
  let count = 0
  for (const _ of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)) count++
  return count
}

export function countText(text: string): TextCounts {
  const plain = text.replace(/\r\n?/g, '\n')
  // Docs counts two words in `it’s` and one in `it's`; here both are one
  const words = plain.replaceAll('’', "'")
  const asian = asianCharCount(words)
  const other = nonAsianWordCount(words)
  const characters = characterCount(plain)
  const lines = plain === '' ? [] : plain.split('\n')
  return {
    words: asian + other,
    characters,
    charactersNoSpaces: characters - (plain.match(/\s/g) ?? []).length,
    sentences: countSentences(plain),
    // as Word and Docs count them: what a line break ends, unless it is empty
    paragraphs: lines.filter((line) => line.trim() !== '').length,
    lines: lines.length,
    readingSeconds: Math.round((other / WORDS_A_MINUTE + asian / ASIAN_A_MINUTE) * 60),
  }
}
