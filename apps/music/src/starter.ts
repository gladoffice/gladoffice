// SPDX-License-Identifier: Apache-2.0
/**
 * A new song (docs/spec/music.md, New song): eight bars in C, C – G – Am – F twice, with
 * the default pad, arpeggio, bass and drums playing and an empty melody, so Play makes
 * music at once and only the melody is left to write.
 */
import { newScore, type MusicDoc } from '@gladoffice/music-core'

export const STARTER_CHORDS = ['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F']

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
export const melodyIsEmpty = (doc: MusicDoc) =>
  !doc.sections.some((s) =>
    s.bars.some((b) =>
      doc.tracks.some(
        (t) => t.kind === 'notes' && (b.notes[t.id] ?? []).some((e) => e.pitch !== null),
      ),
    ),
  )
