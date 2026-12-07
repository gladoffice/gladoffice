// SPDX-License-Identifier: Apache-2.0
/**
 * A new song (docs/spec/music.md, New song): eight bars in C, C – G – Am – F twice, with
 * the default pad, arpeggio, bass and drums playing and an empty melody, so Play makes
 * music at once and only the melody is left to write.
 */
import { newScore, type MusicDoc } from '@gladoffice/music-core'

const STARTER_CHORDS = ['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F']

export function starterScore(title: string): MusicDoc {
  const doc = newScore(title)
  doc.global = { ...doc.global, key: 'C major', timeSig: [4, 4] }
  doc.sections = [
    {
      ...doc.sections[0]!,
      bars: STARTER_CHORDS.map((symbol) => ({ chords: [{ beat: 1, symbol }], notes: {} })),
    },
  ]
  doc.form = [doc.sections[0]!.id]
  return doc
}

/** Whether no notes track has a single note: the melody is still to write. */
/**
 * The score makes no sound: no note in any notes track, no drum track and no chord
 * symbol for the accompaniment (docs/spec/music.md, Transport).
 */
export const isSilent = (doc: MusicDoc): boolean =>
  melodyIsEmpty(doc) &&
  !doc.tracks.some(
    (t) =>
      t.kind === 'auto' &&
      // a track No accompaniment silenced in every section plays nothing
      !doc.sections.every((s) => s.patterns?.[t.id] === null) &&
      (t.role === 'drums' || doc.sections.some((s) => s.bars.some((b) => b.chords?.length))),
  )

export const melodyIsEmpty = (doc: MusicDoc) =>
  !doc.sections.some((s) =>
    s.bars.some((b) =>
      doc.tracks.some(
        (t) => t.kind === 'notes' && (b.notes[t.id] ?? []).some((e) => e.pitch !== null),
      ),
    ),
  )
