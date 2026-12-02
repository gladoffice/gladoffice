// SPDX-License-Identifier: Apache-2.0
/**
 * Hearing a take (docs/spec/music/hum.md › Analysis, steps 1 to 4): the slow part of hum to
 * score, alone so the editor's Worker loads nothing else (no score model, no synthesizer).
 */
import { segmentNotes, type HumNote } from './notes'
import { trackPitch, type PitchTrack } from './pitch'

/** What the analysis heard: the slow part (pitch and notes), run once per take. */
export interface Heard {
  /** the notes in seconds, at the nearest semitone after the singer's tuning offset */
  notes: HumNote[]
  track: PitchTrack
}

/** Hear a take: pitch tracking and notes. */
export function hearHum(samples: Float32Array, sampleRate: number): Heard {
  const track = trackPitch(samples, sampleRate)
  return { notes: segmentNotes(track), track }
}
