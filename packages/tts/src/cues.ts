// SPDX-License-Identifier: Apache-2.0
/**
 * Captions from word times (docs/spec/tts.md, 5): the words grouped into cues of at most
 * about 42 characters (English) or 20 (Chinese), cut at sentence ends always and at clause
 * marks first when a cue would grow too long; each cue at least 200 ms. A cue's text is the
 * input as written, marks included, and it carries its words' times for karaoke captions.
 * Pure: the result fits the video's caption cues (ms on the video's clock).
 */
import type { SpeechLang } from './g2p'
import type { WordTime } from './timing'

export interface TimedCue {
  start: number
  end: number
  text: string
  words: { t0: number; t1: number; text: string }[]
}

const MAX_CHARS: Record<SpeechLang, number> = { en: 42, zh: 20 }
const SENTENCE_END = /[.!?。！？…]/
const CLAUSE_MARK = /[,;:，；：、—]/
/** the shortest cue, ms */
const CUE_MIN = 200

/** the marks right after a word (up to the next space or letter): they end its cue */
const marksAfter = (text: string, word: WordTime) =>
  /^[^\s\p{L}\p{N}]*/u.exec(text.slice(word.end))![0]

/**
 * The cues of `words` (seconds, from the speech) read from `text`, placed `at` ms on the
 * video's clock.
 */
export function wordsToCues(
  text: string,
  words: readonly WordTime[],
  lang: SpeechLang,
  at = 0,
): TimedCue[] {
  const max = MAX_CHARS[lang]
  const groups: WordTime[][] = []
  let current: WordTime[] = []
  const span = (group: WordTime[]) =>
    text.slice(group[0]!.start, group.at(-1)!.end + marksAfter(text, group.at(-1)!).length).trim()
  for (const word of words) {
    if (current.length && [...span([...current, word])].length > max) {
      // the cue is full: cut after its last clause mark, else before this word
      const clause = current.findLastIndex((w) => CLAUSE_MARK.test(marksAfter(text, w)))
      const cut = clause >= 0 && clause < current.length - 1 ? clause + 1 : current.length
      groups.push(current.slice(0, cut))
      current = current.slice(cut)
    }
    current.push(word)
    if (SENTENCE_END.test(marksAfter(text, word))) {
      groups.push(current)
      current = []
    }
  }
  if (current.length) groups.push(current)
  const ms = (seconds: number) => Math.round(at + seconds * 1000)
  return groups.map((group, i) => {
    const start = ms(group[0]!.t0)
    const next = groups[i + 1]
    const end = Math.max(
      start + CUE_MIN,
      Math.min(ms(group.at(-1)!.t1), next ? ms(next[0]!.t0) : Infinity),
    )
    return {
      start,
      end,
      text: span(group),
      words: group.map((w) => ({ t0: ms(w.t0), t1: ms(w.t1), text: w.text })),
    }
  })
}
