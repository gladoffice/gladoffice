// SPDX-License-Identifier: Apache-2.0
/**
 * A library song's words in another language (docs/spec/music-library.md, Lyrics in the
 * interface language): per section, the words in the editor's lyric text (`Hap-py birth-day
 * dear friend_ …`), written into verse 1 of the song's lyric voice by the `setLyrics` op, so
 * grace notes, tied notes and rests are skipped exactly as when a person types them. Loaded
 * only when a lyrics file has the piece.
 */
import { applyMusicOps, readMusicFile, writeMusicText, type MusicDoc } from '@gladoffice/music-core'
import type { SongLyrics } from './catalog'

/** The track and voice of the first verse 1 syllable, or null in a piece without words. */
function lyricVoice(doc: MusicDoc): { track: string; voice: number } | null {
  for (const section of doc.sections)
    for (const bar of section.bars)
      for (const track of doc.tracks)
        for (const event of bar.notes[track.id] ?? [])
          if (event.lyric?.some((l) => (l.verse ?? 1) === 1))
            return { track: track.id, voice: event.voice ?? 1 }
  return null
}

/**
 * The score with `words` as verse 1 of its lyric voice, the other verses kept; null when it
 * has no words or `words` does not fit (a section it lacks, more syllables than notes).
 */
export function withVerseOne(doc: MusicDoc, words: SongLyrics): MusicDoc | null {
  const at = lyricVoice(doc)
  if (!at) return null
  const cleared = structuredClone(doc)
  for (const section of cleared.sections)
    for (const bar of section.bars)
      for (const event of bar.notes[at.track] ?? []) {
        if ((event.voice ?? 1) !== at.voice || !event.lyric) continue
        const others = event.lyric.filter((l) => (l.verse ?? 1) !== 1)
        if (others.length) event.lyric = others
        else delete event.lyric
      }
  const ops = Object.entries(words).map(([section, text]) => ({
    op: 'setLyrics',
    section,
    bar: 1,
    track: at.track,
    ...(at.voice !== 1 ? { voice: at.voice } : {}),
    text,
  }))
  const result = applyMusicOps(cleared, ops)
  return 'failure' in result ? null : result.doc
}

/**
 * `withVerseOne` on a `.gladmusic` text; the text as it is when the words do not fit or the
 * file is of a newer minor version (rewriting it would drop what this version cannot read).
 */
export function withLyrics(text: string, words: SongLyrics): string {
  const { doc, newer } = readMusicFile(text)
  if (newer) return text
  const sung = withVerseOne(doc, words)
  return sung ? writeMusicText(sung) : text
}
