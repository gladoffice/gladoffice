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

/**
 * The longest audio heard: the tracker keeps about 3 KB per 10 ms frame, so 3 minutes is
 * about 55 MB (a Record melody take is at most 2 minutes after its count-in).
 */
export const MAX_HUM_SECONDS = 180

/**
 * The most samples an audio file may decode to, every channel counted: 3 minutes of 48 kHz
 * stereo (a short FLAC of many channels at a high rate would otherwise decode to gigabytes).
 */
export const MAX_HUM_SAMPLES = MAX_HUM_SECONDS * 48000 * 2

/** Hear a take: pitch tracking and notes. Throws a RangeError past `MAX_HUM_SECONDS`. */
export function hearHum(
  samples: Float32Array,
  sampleRate: number,
  /** hears the share done, 0 to 1, about ten times */
  progress?: (share: number) => void,
  /** the metronome's tempo, when one played */
  bpm?: number,
): Heard {
  if (samples.length > MAX_HUM_SECONDS * sampleRate)
    throw new RangeError(
      `The audio is longer than ${MAX_HUM_SECONDS / 60} minutes; hum to score hears one melody line at a time.`,
    )
  const track = trackPitch(samples, sampleRate, progress)
  return { notes: segmentNotes(track, bpm), track }
}
