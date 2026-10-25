// SPDX-License-Identifier: Apache-2.0
/**
 * Lyrics from text (docs/spec/music.md, Lyrics): a phrase split into one syllable per
 * note. Spaces end words, hyphens split a word into syllables, and an underscore holds
 * the syllable before it over one more note (a melisma).
 */
import type { Lyric, Syllabic } from './model'

/** One note's share of a phrase: a syllable, or `hold` (the note continues a melisma). */
export type LyricStep = { text: string; syllabic?: Syllabic; extend?: true } | { hold: true }

/**
 * "Twin-kle twin-kle lit-tle star__" → Twin(begin) kle(end) … star(extend), hold, hold.
 * An underscore stands alone ("star _ _") or ends a syllable ("star__"); each one is
 * one note more.
 */
export function splitLyrics(text: string): LyricStep[] {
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

/** The lyric list with `verse` set to `next` (undefined removes it), verses in order. */
export function withLyric(lyric: Lyric[] | undefined, verse: number, next: Lyric | undefined) {
  const others = (lyric ?? []).filter((l) => (l.verse ?? 1) !== verse)
  const list = next ? [...others, next] : others
  list.sort((a, b) => (a.verse ?? 1) - (b.verse ?? 1))
  return list.length ? list : undefined
}
