// SPDX-License-Identifier: Apache-2.0
import type { TimelineBar } from '../arrange'
import type { MusicDoc, NoteEvent, Syllabic, Track } from '../model'

/** What an event of a singing track sings; without `text` the syllable before it goes on. */
export interface Sung {
  text?: string
  syllabic?: Syllabic
  /** the syllable is written to hold over the notes after it */
  extend?: true
  grace?: true
}

/**
 * The words of a track's events by timeline bar (docs/spec/music/singer.md): the n-th time a bar
 * plays it sings verse n, or its highest verse below n.
 */
export function sungBy(
  doc: Pick<MusicDoc, 'lyrics'>,
  track: Pick<Track, 'id'>,
  bars: TimelineBar[],
): (event: NoteEvent, bar: number) => Sung {
  const passes = new Map<string, number>()
  const syllables = (event: NoteEvent) =>
    (event.lyric ?? []).filter((l) => l.version === doc.lyrics?.default)
  const verses = bars.map(({ section, bar }) => {
    const key = `${section.id}:${bar}`
    const pass = (passes.get(key) ?? 0) + 1
    passes.set(key, pass)
    const written = (section.bars[bar - 1]!.notes[track.id] ?? []).flatMap((event) =>
      syllables(event).map((l) => l.verse ?? 1),
    )
    return Math.max(0, ...written.filter((verse) => verse <= pass))
  })
  return (event, bar) => {
    const lyric = syllables(event).find((l) => (l.verse ?? 1) === verses[bar])
    return {
      ...(lyric ? { text: lyric.text } : {}),
      ...(lyric?.syllabic ? { syllabic: lyric.syllabic } : {}),
      ...(lyric?.extend ? { extend: true } : {}),
      ...(event.grace ? { grace: true } : {}),
    }
  }
}
