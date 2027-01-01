// SPDX-License-Identifier: Apache-2.0
// The ops of how a track's staff and its notes are written (docs/spec/music/format-ops.md,
// Tracks and Respelling).
import { z } from 'zod'
import { TRACK_CLEFS, VOICE_NUMBERS } from '../model'
import { stringsSchema, tabSchema } from '../tab-schema'
import { MAX_CAPO, TAB_TUNING_NAMES } from '../tab'
import { MAX_TRANSPOSE } from '../written-key'

export const setTrackClefSchema = z
  .strictObject({
    op: z.literal('setTrackClef'),
    track: z.string().min(1),
    clef: z
      .enum(TRACK_CLEFS)
      .nullable()
      .describe(
        'null: chosen from the notes or the instrument again; with section, no change in that bar',
      ),
    section: z
      .string()
      .min(1)
      .optional()
      .describe(
        "change the clef from this section's bar to the next change (default: the track's)",
      ),
    bar: z.number().int().min(1).optional().describe('with section: the bar (default 1)'),
  })
  .describe(
    "A notes track's clef, or a clef change from a bar on; it moves no note (a drum voice keeps the percussion staff)",
  )

const bar = z.number().int().min(1)
export const respellNotesSchema = z
  .strictObject({
    op: z.literal('respellNotes'),
    section: z.string().min(1).optional().describe('default: every section'),
    bar: bar.optional().describe('first bar of the section (default 1)'),
    toBar: bar.optional().describe('last bar (default: bar, else the last)'),
    track: z.string().min(1).optional().describe('default: every notes track'),
    voice: z
      .number()
      .int()
      .min(1)
      .max(VOICE_NUMBERS.length)
      .optional()
      .describe('default: every voice'),
    byKey: z.boolean().optional().describe("true: the key's own spelling, no context"),
  })
  .describe(
    'Name the notes outside the key from the notes and the chord symbol around them (C# before D in D minor, Db in F minor), in place of the names they had; no pitch changes',
  )

export const setTrackTabSchema = z
  .strictObject({
    op: z.literal('setTrackTab'),
    track: z.string().min(1),
    strings: z
      .union([z.enum(TAB_TUNING_NAMES), tabSchema.shape.strings], {
        error: `neither a tuning's name (${TAB_TUNING_NAMES.join(', ')}) nor the strings' MIDI pitches`,
      })
      .nullable()
      .describe(
        "a tuning's name, or the open strings' MIDI pitches from string 1 (the top line, the thinnest) down; null removes the tablature",
      ),
    capo: z
      .number()
      .int()
      .min(0)
      .max(MAX_CAPO)
      .optional()
      .describe('the fret the capo is on (default 0: none); the frets written count from it'),
  })
  .describe(
    "Tablature under a notes track's staff, linked to its notes: each gets a string and fret by a playable rule, or the string chosen for the note; no pitch or sound changes",
  )

/** `setNote`'s own field, here for the size of schemas.ts. */
export const noteStrings = stringsSchema
  .nullable()
  .optional()
  .describe(
    "tablature: the string of each pitch, the note's own first, then its chord upwards; 0: chosen for you; null: all chosen",
  )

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
        'semitones from where it is written to where it sounds: B♭ clarinet or trumpet -2, F horn -7, alto saxophone -9, tenor saxophone -14, guitar or double bass -12; null or 0: written as it sounds',
      ),
  })
  .describe(
    "Show a notes track in its instrument's written key: its staff and MusicXML move, its sound and every op's pitches stay",
  )
