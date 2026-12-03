// SPDX-License-Identifier: Apache-2.0
/**
 * A library song's words in another language (docs/spec/music-library.md, Lyrics in the
 * interface language): one syllable per sounding note of the lyric track, written as the
 * file writes a lyric (`Hap-`, `-py`, `-kle-`, `friend_`, `""` for none), put into verse 1.
 * Loaded only when a lyrics file has the piece.
 */
import type { Lyric, MusicDoc, NoteEvent } from '@gladoffice/music-core'
import { readMusicText, writeMusicText } from '@gladoffice/music-core/file-text'

/** The lyric track's sounding notes in bar order, or null when no track has a verse 1 lyric. */
function lyricNotes(doc: MusicDoc): NoteEvent[] | null {
  const sung = (event: NoteEvent) => event.lyric?.some((l) => (l.verse ?? 1) === 1)
  const bars = doc.sections.flatMap((section) => section.bars)
  for (const track of doc.tracks) {
    if (track.kind !== 'notes') continue
    const notes = bars.flatMap((bar) => bar.notes[track.id] ?? []).filter((e) => e.pitch !== null)
    if (notes.some(sung)) return notes
  }
  return null
}

/** A syllable as the file writes it, as a verse 1 lyric; null for `""`. */
export function readSyllable(token: string): Lyric | null {
  let text = token
  const extend = text.endsWith('_')
  if (extend) text = text.slice(0, -1)
  const before = text.length > 1 && text.startsWith('-')
  const after = text.length > 1 && text.endsWith('-')
  text = text.slice(before ? 1 : 0, after ? -1 : undefined)
  if (!text) return null
  const syllabic = before && after ? 'middle' : before ? 'end' : after ? 'begin' : undefined
  return { text, ...(syllabic ? { syllabic } : {}), ...(extend ? { extend: true } : {}) }
}

/** A verse 1 lyric as the file writes it (the inverse of `readSyllable`). */
function writeSyllable(lyric: Lyric | undefined): string {
  if (!lyric) return ''
  const { text, syllabic, extend } = lyric
  const before = syllabic === 'middle' || syllabic === 'end' ? '-' : ''
  const after = syllabic === 'middle' || syllabic === 'begin' ? '-' : ''
  return `${before}${text}${after}${extend ? '_' : ''}`
}

/** The piece's own verse 1, one syllable per note of its lyric track; null without lyrics. */
export function verseOne(doc: MusicDoc): string[] | null {
  return (
    lyricNotes(doc)?.map((note) => writeSyllable(note.lyric?.find((l) => (l.verse ?? 1) === 1))) ??
    null
  )
}

/**
 * The score with `syllables` as verse 1 of its lyric track, the other verses kept; the score
 * unchanged when it has no lyric track or `syllables` is not one per note.
 */
export function withVerseOne(doc: MusicDoc, syllables: readonly string[]): MusicDoc {
  const notes = lyricNotes(doc)
  if (!notes || notes.length !== syllables.length) return doc
  const copy = structuredClone(doc)
  const target = lyricNotes(copy)!
  target.forEach((note, i) => {
    const others = (note.lyric ?? []).filter((l) => (l.verse ?? 1) !== 1)
    const own = readSyllable(syllables[i]!)
    const lyric = own ? [own, ...others] : others
    if (lyric.length) note.lyric = lyric
    else delete note.lyric
  })
  return copy
}

/** `withVerseOne` on a `.gladmusic` text. */
export function withLyrics(text: string, syllables: readonly string[]): string {
  const doc = readMusicText(text)
  const sung = withVerseOne(doc, syllables)
  return sung === doc ? text : writeMusicText(sung)
}
