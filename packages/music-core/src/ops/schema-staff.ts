// SPDX-License-Identifier: Apache-2.0
// The ops of how a track's staff is written (docs/spec/music/format-ops.md, Tracks).
import { z } from 'zod'
import { TRACK_CLEFS } from '../model'
import { MAX_TRANSPOSE } from '../written-key'

export const setTrackClefSchema = z
  .strictObject({
    op: z.literal('setTrackClef'),
    track: z.string().min(1),
    clef: z
      .enum(TRACK_CLEFS)
      .nullable()
      .describe('null: chosen from the notes or the instrument again'),
  })
  .describe("A notes track's clef; it moves no note (a drum voice keeps the percussion staff)")

export const setTrackTransposeSchema = z
  .strictObject({
    op: z.literal('setTrackTranspose'),
    track: z.string().min(1),
    semitones: z
      .number()
      .int()
      .min(-MAX_TRANSPOSE)
      .max(MAX_TRANSPOSE)
      .nullable()
      .describe(
        'how far it sounds from where it is written: B♭ clarinet or trumpet -2, F horn -7, alto saxophone -9, tenor saxophone -14, guitar or double bass -12; null or 0: written as it sounds',
      ),
  })
  .describe(
    "Show a notes track in its instrument's written key: its staff and MusicXML move, its sound and every op's pitches stay",
  )
