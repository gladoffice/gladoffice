// SPDX-License-Identifier: Apache-2.0
// A cue's word times (docs/spec/video.md, 10, Word-timed captions): the rules a word table
// keeps (inside the cue, sorted, never overlapping, spelling the cue's text with spaces and
// punctuation aside), how many words are spoken at a time, and how far into the text they
// reach. Pure: every design's file reader keeps the words through `fitCues`.
import type { CaptionCue, CaptionWord } from '../types-video'
// the reader's rules live with the document model (every design's file reader keeps the words)
export { MAX_WORDS, wordsProblem, fitWords } from './model'
import { SKIPPED, letters } from './model'

/** how many of the cue's words are spoken `t` ms into the video (a word from its `t0`) */
export function wordsRead(cue: Pick<CaptionCue, 'words'>, t: number): number {
  const words = cue.words ?? []
  let n = 0
  while (n < words.length && words[n]!.t0 <= t) n++
  return n
}

/** a moment at which exactly `read` of the cue's words are spoken (the cue's start for none) */
export function readTime(cue: Pick<CaptionCue, 'start' | 'words'>, read: number): number {
  return read > 0 ? (cue.words?.[read - 1]?.t0 ?? cue.start) : cue.start
}

/**
 * How many of the text's non-space characters the first `read` words cover: the letters
 * they spell and the punctuation right after the last of them (it takes that word's colour).
 */
export function readChars(cue: Pick<CaptionCue, 'text' | 'words'>, read: number): number {
  const words = cue.words ?? []
  if (read <= 0 || !words.length) return 0
  if (read >= words.length) return [...cue.text].filter((ch) => !/\s/u.test(ch)).length
  let need = letters(
    words
      .slice(0, read)
      .map((w) => w.text)
      .join(''),
  ).length
  let count = 0
  const chars = [...cue.text]
  let i = 0
  for (; i < chars.length && need > 0; i++) {
    const ch = chars[i]!
    if (/\s/u.test(ch)) continue
    count++
    if (!SKIPPED.test(ch)) need--
  }
  // the punctuation right after the last spoken word
  for (; i < chars.length && SKIPPED.test(chars[i]!) && !/\s/u.test(chars[i]!); i++) count++
  return count
}

/** the words moved by `by` ms (a cue moved on the timeline keeps its words with it) */
export const shiftWords = (words: readonly CaptionWord[], by: number): CaptionWord[] =>
  words.map((w) => ({ ...w, t0: w.t0 + by, t1: w.t1 + by }))
