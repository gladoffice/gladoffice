// SPDX-License-Identifier: Apache-2.0
// The choices of a part's written key in the track settings (docs/spec/music/editor.md, Tracks
// in the panel › Written for).

/** Semitones the usual transposing instruments sound from where they are written; 0 = as it sounds. */
const USUAL = [0, 3, 2, -2, -3, -5, -7, -9, -14, -21, 12, -12]
const NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']

/** The choices, an imported part's own one among them. */
export const writtenKeys = (current = 0) => (USUAL.includes(current) ? USUAL : [...USUAL, current])

/** "B♭ (−2)": the note a written C sounds, as players name their instruments. */
export const writtenLabel = (semitones: number) =>
  `${NAMES[((semitones % 12) + 12) % 12]} (${semitones > 0 ? '+' : '−'}${Math.abs(semitones)})`
