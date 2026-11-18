// SPDX-License-Identifier: Apache-2.0
// A cue's word times (docs/spec/video.md, 10, Word-timed captions): the rules a word table
// keeps (inside the cue, sorted, never overlapping, spelling the cue's text with spaces and
// punctuation aside), how many words are spoken at a time, and how far into the text they
// reach. Pure: every design's file reader keeps the words through `fitCues`.
import type { CaptionCue, CaptionWord } from '../types-video'

/** the most words a cue holds (its text is at most 500 characters) */
export const MAX_WORDS = 500

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** what is left of a text without spaces and punctuation: what the words must spell */
const SKIPPED = /[\s\p{P}]/u
const letters = (text: string): string => [...text].filter((ch) => !SKIPPED.test(ch)).join('')

/**
 * Why `words` cannot be `cue`'s word table (one sentence naming the word), or null when it
 * can: each word `t0 < t1` within the cue, sorted and never overlapping, at most 500, the
 * words joined spelling the cue's text when spaces and punctuation are left out.
 */
export function wordsProblem(
  cue: Pick<CaptionCue, 'start' | 'end' | 'text'>,
  words: readonly CaptionWord[],
): string | null {
  if (!words.length) return 'give at least one word'
  if (words.length > MAX_WORDS) return `a cue holds at most ${MAX_WORDS} words`
  let last = cue.start
  for (const [i, w] of words.entries()) {
    if (!finite(w.t0) || !finite(w.t1) || typeof w.text !== 'string')
      return `word ${i} needs t0, t1 (ms) and text`
    if (!(w.t1 > w.t0)) return `word ${i} ends before it starts (t0 ${w.t0}, t1 ${w.t1})`
    if (w.t0 < cue.start) return `word ${i} starts before the cue (start ${cue.start} ms)`
    if (w.t1 > cue.end) return `word ${i} ends after the cue (end ${cue.end} ms)`
    if (w.t0 < last) return `word ${i} starts before word ${i - 1} ends: words are sorted and never overlap`
    last = w.t1
  }
  if (letters(words.map((w) => w.text).join('')) !== letters(cue.text))
    return "the words do not spell the cue's text (spaces and punctuation aside)"
  return null
}

/** the cue with its words when they keep the rules (whole ms), without them otherwise */
export function fitWords<C extends CaptionCue>(cue: C): C {
  const { words, ...rest } = cue
  if (!Array.isArray(words)) return words === undefined ? cue : (rest as C)
  const kept = words.map((w) => ({
    t0: Math.round(w?.t0),
    t1: Math.round(w?.t1),
    text: String(w?.text ?? ''),
  }))
  return wordsProblem(cue, kept) ? (rest as C) : ({ ...rest, words: kept } as C)
}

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
