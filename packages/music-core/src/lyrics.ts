// SPDX-License-Identifier: Apache-2.0
/**
 * Lyrics from text (docs/spec/music.md, Lyrics): a phrase split into one syllable per
 * note. Spaces end words, hyphens split a word into syllables, and an underscore holds
 * the syllable before it over one more note (a melisma).
 */
import { sortedLyrics } from './lyric-versions'
import type { Lyric, Syllabic } from './model'

/** One note's share of a phrase: a syllable, or `hold` (the note continues a melisma). */
export type LyricStep = { text: string; syllabic?: Syllabic; extend?: true } | { hold: true }

/** The most characters one syllable keeps (the file's limit). */
export const MAX_LYRIC_TEXT = 40
const LONG_RUN = new RegExp(`[^\\s_-]{${MAX_LYRIC_TEXT + 1},}`, 'g')
/** Between two characters, punctuation and combining marks kept with the character they belong to. */
const CHARACTERS = /(?<=[^\p{Ps}\p{Pi}])(?=[^\p{M}\p{Pe}\p{Pf}\p{Po}])/u

/**
 * A run too long for one note (a line of Chinese, Japanese or Thai, written without spaces) with
 * spaces put in: one character a note, or as few more as the `notes` left for it need.
 */
function spread(text: string, notes: number): string {
  const runs = text.match(LONG_RUN)?.length ?? 0
  if (!runs) return text
  const others = steps(text).length - runs
  const share = Math.max(1, Math.floor((notes - others) / runs))
  return text.replace(LONG_RUN, (run) => {
    const parts = run.split(CHARACTERS).flatMap((part) => part.match(/.{1,20}/gsu)!)
    const size = Math.ceil(parts.length / share)
    const out: string[] = []
    let taken = size
    for (const part of parts) {
      const joined = (out.at(-1) ?? '') + part
      if (taken < size && joined.length <= MAX_LYRIC_TEXT) out[out.length - 1] = joined
      else {
        out.push(part)
        taken = 0
      }
      taken++
    }
    return out.join(' ')
  })
}

/**
 * "Twin-kle twin-kle lit-tle star__" → Twin(begin) kle(end) … star(extend), hold, hold.
 * An underscore stands alone ("star _ _") or ends a syllable ("star__"); each one is
 * one note more. `notes` is how many notes there are for the text (`spread`).
 */
export const splitLyrics = (text: string, notes = Infinity): LyricStep[] =>
  steps(spread(text, notes))

function steps(text: string): LyricStep[] {
  const out: LyricStep[] = []
  const hold = () => {
    const last = [...out]
      .reverse()
      .find((s): s is Exclude<LyricStep, { hold: true }> => !('hold' in s))
    if (last) last.extend = true
    out.push({ hold: true })
  }
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const syllables = word.split('-')
    const spoken = syllables.filter((s) => s.replace(/_/g, '') !== '')
    let index = 0
    for (const raw of syllables) {
      const body = raw.replace(/_+$/, '')
      const holds = raw.length - body.length
      if (body.replace(/_/g, '') !== '') {
        const syllabic: Syllabic | undefined =
          spoken.length === 1
            ? undefined
            : index === 0
              ? 'begin'
              : index === spoken.length - 1
                ? 'end'
                : 'middle'
        out.push({ text: body, ...(syllabic ? { syllabic } : {}) })
        index++
      }
      for (let k = 0; k < (body.replace(/_/g, '') === '' ? raw.length : holds); k++) hold()
    }
  }
  return out
}

/**
 * The lyric list with `version`'s `verse` set to `next` (undefined removes it), in the file's
 * order: versions as `order` (the song's `lyrics.versions`) lists them, then verses.
 */
export function withLyric(
  lyric: Lyric[] | undefined,
  version: string,
  verse: number,
  next: Lyric | undefined,
  order: readonly string[],
) {
  const others = (lyric ?? []).filter((l) => l.version !== version || (l.verse ?? 1) !== verse)
  const list = sortedLyrics(next ? [...others, next] : others, order)
  return list.length ? list : undefined
}
