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
 * has no words or `words` does not fit: a section with words that `words` leaves out or
 * empty, a section it lacks, more syllables than notes.
 */
export function withVerseOne(doc: MusicDoc, words: SongLyrics): MusicDoc | null {
  const at = lyricVoice(doc)
  if (!at) return null
  const own = (event: { voice?: number }) => (event.voice ?? 1) === at.voice
  const cleared = structuredClone(doc)
  const sung = new Set<string>()
  for (const section of cleared.sections)
    for (const bar of section.bars)
      for (const event of bar.notes[at.track] ?? []) {
        if (!own(event) || !event.lyric) continue
        const others = event.lyric.filter((l) => (l.verse ?? 1) !== 1)
        if (others.length !== event.lyric.length) sung.add(section.id)
        if (others.length) event.lyric = others
        else delete event.lyric
      }
  for (const id of sung) if (!words[id]?.trim()) return null
  // each section from its first note not tied over from the section before, as one
  // `setLyrics` over the whole line would start it (`tiedIn` carried across sections)
  const ops = []
  let tiedIn = false
  for (const section of cleared.sections) {
    let start: { bar: number; note: number } | null = null
    section.bars.forEach((bar, b) => {
      bar.notes[at.track]?.filter(own).forEach((event, n) => {
        if (event.grace) return
        if (event.pitch === null) tiedIn = false
        else {
          if (!tiedIn && !start) start = { bar: b + 1, note: n + 1 }
          tiedIn = !!event.tie
        }
      })
    })
    const text = words[section.id]
    if (text === undefined) continue
    if (!start) return null
    ops.push({
      op: 'setLyrics',
      section: section.id,
      ...(start as { bar: number; note: number }),
      track: at.track,
      ...(at.voice !== 1 ? { voice: at.voice } : {}),
      text,
    })
  }
  for (const id of Object.keys(words))
    if (!cleared.sections.some((section) => section.id === id)) return null
  const result = applyMusicOps(cleared, ops)
  return 'failure' in result ? null : result.doc
}

/**
 * The `.gladmusic` text with `words` as verse 1, or null when they do not fit, the result
 * would not open (a syllable over the file's limits), or the file is of a newer minor version
 * (rewriting it would drop what this version cannot read).
 */
export function sungText(text: string, words: SongLyrics): string | null {
  const { doc, newer } = readMusicFile(text)
  if (newer) return null
  const sung = withVerseOne(doc, words)
  if (!sung) return null
  const out = writeMusicText(sung)
  try {
    readMusicFile(out)
  } catch {
    return null
  }
  return out
}

/** `sungText`, or the text as it is. */
export function withLyrics(text: string, words: SongLyrics): string {
  return sungText(text, words) ?? text
}
