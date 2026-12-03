// SPDX-License-Identifier: Apache-2.0
/**
 * A library song's words in another language (docs/spec/music-library.md, Lyrics in the
 * interface language): per section, the words in the editor's lyric text (`Hap-py birth-day
 * dear friend_ …`), written into verse 1 of the song's lyric voice by the `setLyrics` op, so
 * grace notes, tied notes and rests are skipped exactly as when a person types them. Loaded
 * only when a lyrics file has the piece.
 */
import {
  applyMusicOps,
  readMusicFile,
  writeMusicText,
  type MusicDoc,
  type Section,
} from '@gladoffice/music-core'
import type { SongLyrics } from './catalog'

interface LyricVoice {
  track: string
  voice: number
}

/** The track and voice of the first verse 1 syllable, or null in a piece without words. */
function lyricVoice(doc: MusicDoc): LyricVoice | null {
  for (const section of doc.sections)
    for (const bar of section.bars)
      for (const track of doc.tracks)
        for (const event of bar.notes[track.id] ?? [])
          if (event.lyric?.some((l) => (l.verse ?? 1) === 1))
            return { track: track.id, voice: event.voice ?? 1 }
  return null
}

/**
 * Walks a section's notes of the voice as `setLyrics` does: grace notes skipped, a rest (or a
 * bar without the track, a full-bar rest) ends a tie. Gives the first note not tied in (with
 * `tiedIn` from the section played before) and whether the section ends tied.
 */
function walk(section: Section, at: LyricVoice, tiedIn: boolean) {
  let tied = tiedIn
  let first: { bar: number; note: number } | undefined
  section.bars.forEach((bar, b) => {
    const events = (bar.notes[at.track] ?? []).filter((e) => (e.voice ?? 1) === at.voice)
    if (!events.length) tied = false
    events.forEach((event, n) => {
      if (event.grace) return
      if (event.pitch === null) {
        tied = false
        return
      }
      if (!tied && !first) first = { bar: b + 1, note: n + 1 }
      tied = !!event.tie
    })
  })
  return { first, endsTied: tied }
}

/** Whether a verse 1 lyric is a sung syllable (not a held note). */
const syllables = (doc: MusicDoc, at: LyricVoice) =>
  doc.sections
    .flatMap((section) => section.bars)
    .flatMap((bar) => bar.notes[at.track] ?? [])
    .filter((e) => (e.voice ?? 1) === at.voice && e.lyric?.some((l) => (l.verse ?? 1) === 1)).length

/**
 * The score with `words` as verse 1 of its lyric voice, the other verses kept; null when it
 * has no words or `words` does not fit: an entry that is not sections of text, a section with
 * words that `words` leaves out or empty, a section it lacks, more syllables than notes, or
 * fewer sung syllables than the score's own verse 1.
 */
export function withVerseOne(doc: MusicDoc, words: SongLyrics): MusicDoc | null {
  const at = lyricVoice(doc)
  if (!at || !words || typeof words !== 'object' || Array.isArray(words)) return null
  if (Object.values(words).some((text) => typeof text !== 'string' || !text.trim())) return null
  if (Object.keys(words).some((id) => !doc.sections.some((section) => section.id === id)))
    return null
  const before = syllables(doc, at)
  const cleared = structuredClone(doc)
  for (const section of cleared.sections)
    for (const bar of section.bars)
      for (const event of bar.notes[at.track] ?? []) {
        if ((event.voice ?? 1) !== at.voice || !event.lyric) continue
        const others = event.lyric.filter((l) => (l.verse ?? 1) !== 1)
        if (others.length === event.lyric.length) continue
        if (words[section.id] === undefined) return null
        if (others.length) event.lyric = others
        else delete event.lyric
      }
  // a section's words start at its first note not tied in from the section played before it
  // (the form's order), as one `setLyrics` over the whole line would start them
  const endsTied = new Map(
    cleared.sections.map((section) => [section.id, walk(section, at, false).endsTied]),
  )
  const ops = []
  for (const section of cleared.sections) {
    const text = words[section.id]
    if (text === undefined) continue
    const played = cleared.form.indexOf(section.id)
    const tiedIn = played > 0 && endsTied.get(cleared.form[played - 1]!) === true
    const first = walk(section, at, tiedIn).first
    if (!first) return null
    ops.push({
      op: 'setLyrics',
      section: section.id,
      ...first,
      track: at.track,
      ...(at.voice !== 1 ? { voice: at.voice } : {}),
      text,
    })
  }
  const result = applyMusicOps(cleared, ops)
  if ('failure' in result || syllables(result.doc, at) < before) return null
  return result.doc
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
