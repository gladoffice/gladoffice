// SPDX-License-Identifier: Apache-2.0
// A transcript as caption cues and plain text (docs/spec/stt.md, 2), through the subtitle
// module's word rules, so transcribed and spoken captions are cut the same way.
import { wordsToCues, type CueWord, type SubtitleCue } from '@gladoffice/subtitles-core'
import type { Transcript } from './api'
import { UNSPACED } from './tokenizer'

/** a pause this long ends a cue even mid-sentence */
const PAUSE = 1000

/** written without spaces, and Whisper's pieces are often parts of words */
const PIECES = new Set(['th', 'lo', 'my', 'km'])

/** the pieces joined until a word of `language` ends with one */
function wholeWords(pieces: readonly CueWord[], language: string): CueWord[] {
  const text = pieces.map((p) => p.text).join('')
  const ends = new Set<number>()
  for (const { index, segment } of new Intl.Segmenter(language, { granularity: 'word' }).segment(
    text,
  ))
    ends.add(index + segment.length)
  const words: CueWord[] = []
  let at = 0
  let open: CueWord | undefined
  for (const piece of pieces) {
    at += piece.text.length
    if (open) {
      open.text += piece.text
      open.t1 = piece.t1
    } else words.push((open = { ...piece }))
    if (ends.has(at)) open = undefined
  }
  return words
}

/** cues with word times, ms; `at` ms added (where the audio starts on the video) */
export function transcriptCues(
  transcript: Transcript,
  at = 0,
): (SubtitleCue & { words: CueWord[] })[] {
  const lang = UNSPACED.has(transcript.language) || transcript.language === 'ko' ? 'zh' : 'en'
  const words = transcript.segments.flatMap((s) => s.words).filter((w) => w.text)
  const groups: CueWord[][] = []
  for (const w of words) {
    const last = groups.at(-1)?.at(-1)
    // wordsToCues reads seconds
    const word = { t0: w.t0 / 1000, t1: w.t1 / 1000, text: w.text }
    if (!last || w.t0 - last.t1 * 1000 >= PAUSE) groups.push([word])
    else groups.at(-1)!.push(word)
  }
  const { language } = transcript
  return groups.flatMap((group) =>
    wordsToCues(PIECES.has(language) ? wholeWords(group, language) : group, lang, at),
  )
}

/** the transcript as text, a paragraph per segment */
export const transcriptText = (transcript: Transcript): string =>
  transcript.segments.map((s) => s.text).join('\n') + (transcript.segments.length ? '\n' : '')
