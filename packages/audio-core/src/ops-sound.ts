// SPDX-License-Identifier: Apache-2.0
/**
 * The catalogue's sound ops (docs/spec/sound-effects.md, Placed and synthesized sounds):
 * a built-in sound effect (`insertSound`) or a synthesized one (`insertSynth`) placed by
 * seconds on a track. Only the schemas and notes live here, so the editor's first open
 * carries no synthesizer; `./sound-place` (loaded with a batch that uses one of these ops)
 * places them, and the recipes load from `@gladoffice/music-core` on use.
 */
import type { JsonSchema } from '@gladoffice/platform/op-catalog'

const num = (description: string, minimum?: number, maximum?: number): JsonSchema => ({
  type: 'number',
  description,
  ...(minimum !== undefined ? { minimum } : {}),
  ...(maximum !== undefined ? { maximum } : {}),
})
const track: JsonSchema = {
  type: 'string',
  description: 'track id from audio_read (default: the selected track, else the first)',
}

export const SOUND_OPS = {
  insertSound: {
    group: 'sound',
    note: "Insert a built-in sound effect (`sound`, its id) as a clip at `at` seconds (default: the cursor) on the track (default: the selected one); what follows moves later, and the clip is selected. In a document without tracks it goes on a new track named `name` (default: the sound's name).",
    fields: {
      sound: { type: 'string', description: "the sound effect's id" },
      track,
      at: num('where, seconds', 0),
      name: { type: 'string', description: "the new track's name, when there is no track" },
    },
    required: ['sound'],
    example: '{"op":"insertSound","sound":"whoosh","at":3.5}',
  },
}

export type SoundOpName = keyof typeof SOUND_OPS
export const isSoundOp = (name: string): name is SoundOpName => name in SOUND_OPS
