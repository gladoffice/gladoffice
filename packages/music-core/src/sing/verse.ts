// SPDX-License-Identifier: Apache-2.0
import type { TimelineBar } from '../arrange'
import { scoreEvents, UNKNOWN_LYRIC_LANG } from '../lyric-versions'
import type { MusicDoc, NoteEvent, Syllabic, Track } from '../model'

/** What an event of a singing track sings; without `text` the syllable before it goes on. */
export interface Sung {
  text?: string
  syllabic?: Syllabic
  /** the syllable is written to hold over the notes after it */
  extend?: true
  grace?: true
}

/** Kanji with their reading in kana in brackets after them, as the reading alone. */
const READ_KANJI =
  /\p{Script=Han}+\s*[(（《〈[［]([\p{Script=Hiragana}\p{Script=Katakana}ー]+)[)）》〉\]］]/gu
export const withReadings = (text: string) => text.normalize('NFC').replace(READ_KANJI, '$1')
export const hasKanji = (text: string) => /\p{Script=Han}/u.test(withReadings(text))

const primaryLanguage = (lang: string) => lang.toLowerCase().split('-')[0]!

export const hasKana = (text: string) => /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)

/** A lyric that only holds the sound before it: ー, っ, or an importer's lone "-". */
const holds = (text: string) => !/\p{L}/u.test(text.replace(/[ーっッ]/g, ''))

export type SungDoc = Partial<Pick<MusicDoc, 'sections' | 'lyrics'>>

/** A version's language. An import often names none: words with kana are Japanese. */
export function wordsLanguage(doc: SungDoc, id: string | undefined): string {
  const lang = primaryLanguage(doc.lyrics?.versions[id ?? '']?.lang ?? UNKNOWN_LYRIC_LANG)
  if (lang !== UNKNOWN_LYRIC_LANG) return lang
  for (const event of scoreEvents({ sections: doc.sections ?? [] }))
    if (event.lyric?.some((l) => l.version === id && hasKana(l.text))) return 'ja'
  return lang
}

/**
 * The lyric version that is sung: the one the score shows. Kanji do not say how they are read, so
 * where a Japanese one holds some, another Japanese version in kana or Latin letters is sung as its
 * reading, when it has words at every note where the shown one has.
 */
export function sungVersion(doc: SungDoc): string | undefined {
  const shown = doc.lyrics?.default
  const others = Object.keys(doc.lyrics?.versions ?? {}).filter((id) => id !== shown)
  if (!others.length || wordsLanguage(doc, shown) !== 'ja') return shown
  let kanji = false
  let readings = others.filter((id) => wordsLanguage(doc, id) === 'ja')
  for (const { lyric = [] } of scoreEvents({ sections: doc.sections ?? [] }))
    for (const { version, verse = 1, text } of lyric) {
      const isShown = version === shown
      if (isShown && hasKanji(text)) kanji = true
      readings = readings.filter((id) =>
        isShown
          ? holds(text) || lyric.some((l) => l.version === id && (l.verse ?? 1) === verse)
          : id !== version || !hasKanji(text),
      )
    }
  return kanji ? (readings.find((id) => sameVerses(doc, id, shown)) ?? shown) : shown
}

function sameVerses(doc: SungDoc, a: string, b: string | undefined): boolean {
  const verses = (id: string | undefined) =>
    new Set(
      [...scoreEvents({ sections: doc.sections ?? [] })].flatMap((event) =>
        (event.lyric ?? []).flatMap((l) => (l.version === id ? [l.verse ?? 1] : [])),
      ),
    ).size
  return verses(a) === verses(b)
}

/**
 * The words of a track's events by timeline bar (docs/spec/music/singer.md): the n-th time a bar
 * plays it sings verse n, or its highest verse below n. A second ending counts the passes of its repeat.
 */
export function sungBy(
  doc: Pick<MusicDoc, 'lyrics' | 'sections'>,
  track: Pick<Track, 'id'>,
  bars: TimelineBar[],
): (event: NoteEvent, bar: number) => Sung {
  const passes = new Map<string, number>()
  const version = sungVersion(doc)
  const syllables = (event: NoteEvent) => (event.lyric ?? []).filter((l) => l.version === version)
  const verses = bars.map(({ section, bar, repeatPass }) => {
    const key = `${section.id}:${bar}`
    const pass = (passes.get(key) ?? 0) + 1
    passes.set(key, pass)
    const written = (section.bars[bar - 1]!.notes[track.id] ?? []).flatMap((event) =>
      syllables(event).map((l) => l.verse ?? 1),
    )
    return Math.max(0, ...written.filter((verse) => verse <= Math.max(pass, repeatPass)))
  })
  return (event, bar) => {
    const lyric = syllables(event).find((l) => (l.verse ?? 1) === verses[bar])
    return {
      ...(lyric && !holds(lyric.text) ? { text: lyric.text } : {}),
      ...(lyric?.syllabic ? { syllabic: lyric.syllabic } : {}),
      ...(lyric?.extend ? { extend: true } : {}),
      ...(event.grace ? { grace: true } : {}),
    }
  }
}
