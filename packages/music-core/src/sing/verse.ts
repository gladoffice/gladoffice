// SPDX-License-Identifier: Apache-2.0
import type { TimelineBar } from '../arrange'
import { scoreEvents } from '../lyric-versions'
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

export const primaryLanguage = (lang: string) => lang.toLowerCase().split('-')[0]!

/**
 * The lyric version that is sung: the one the score shows. Kanji do not say how they are read, so
 * where a Japanese one holds some, another Japanese version of the same verses that is all in kana
 * or Latin letters is sung as its reading.
 */
export function sungVersion(
  doc: Pick<MusicDoc, 'lyrics'> & Partial<Pick<MusicDoc, 'sections'>>,
): string | undefined {
  const shown = doc.lyrics?.default
  const versions = doc.lyrics?.versions ?? {}
  const japanese = Object.keys(versions).filter(
    (id) => primaryLanguage(versions[id]!.lang) === 'ja',
  )
  if (!shown || !japanese.includes(shown) || japanese.length < 2) return shown
  const kanji = new Set<string>()
  const verses = new Map(japanese.map((id) => [id, new Set<number>()]))
  for (const event of scoreEvents({ sections: doc.sections ?? [] }))
    for (const { version, verse, text } of event.lyric ?? []) {
      verses.get(version)?.add(verse ?? 1)
      if (hasKanji(text)) kanji.add(version)
    }
  const of = (id: string) => [...verses.get(id)!].sort().join()
  return kanji.has(shown)
    ? (japanese.find((id) => !kanji.has(id) && of(id) === of(shown)) ?? shown)
    : shown
}

/** A lyric that only holds the sound before it: ー, っ, or an importer's lone "-". */
const holds = (text: string) => !/\p{L}/u.test(text.replace(/[ーっッ]/g, ''))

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
