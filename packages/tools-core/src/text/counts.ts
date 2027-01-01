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

export function countText(text: string): TextCounts {
  const plain = text.replace(/\r\n?/g, '\n')
  const asian = asianCharCount(plain)
  const other = nonAsianWordCount(plain)
  // an emoji is one character, not the two halves it is stored in
  const characters = plain.length - (plain.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g) ?? []).length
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
