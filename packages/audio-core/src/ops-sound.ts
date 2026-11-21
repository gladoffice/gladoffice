// SPDX-License-Identifier: Apache-2.0
/**
 * The catalogue's sound ops (docs/spec/sound-effects.md, Placed and synthesized sounds):
 * a built-in sound effect (`insertSound`) or a synthesized one (`insertSynth`) placed by
 * seconds on a track. Only the schemas and notes live here, so the editor's first open
 * carries no synthesizer; `./sound-place` (loaded with a batch that uses one of these ops)
 * places them, and the recipes load from `@gladoffice/music-core` on use. The hosts that
 * load later (the CLI, the agent surface) pass the recipes' parameters and the built-ins'
 * lengths, peaks and bands for the guide (`soundNote`).
 */
import type { JsonSchema } from '@gladoffice/platform/op-catalog'

const num = (description: string, minimum?: number, maximum?: number): JsonSchema => ({
  type: 'number',
  description,
  ...(minimum !== undefined ? { minimum } : {}),
  ...(maximum !== undefined ? { maximum } : {}),
})
const text = (description: string): JsonSchema => ({ type: 'string', description })
const oneOf = (values: string[], description: string): JsonSchema => ({
  type: 'string',
  enum: values,
  description,
})

/** the recipes `insertSynth` takes (music-core `sfx/synth-spec.ts`; a test keeps them equal) */
export const SYNTH_RECIPE_NAMES = ['tone', 'noise', 'pluck', 'bell', 'impact', 'tick']

const SEED: JsonSchema = {
  type: 'integer',
  description: 'the seed of the randomness, a whole number 0 or more (default: from the op)',
  minimum: 0,
}

const PLACE: Record<string, JsonSchema> = {
  track: text('track id from audio_read (default: the selected track, else the first)'),
  at: num('where, seconds (default: the cursor)', 0),
  align: oneOf(['onset', 'peak', 'end'], 'what lands on at (default onset)'),
  pan: num('a fraction from -1 (left) to 1 (right); stereo only', -1, 1),
  vary: num('0 to 1: seeded small level, pitch and pan variation', 0, 1),
  seed: SEED,
  reverbSend: num('0 to 1: the clip carries its own reverb tail', 0, 1),
  name: text("the new track's name, when there is no track"),
}

export const SOUND_OPS = {
  insertSound: {
    group: 'sound',
    note: "Place a built-in sound effect (`sound`, its id) at `at` seconds; `mode` insert by default (what follows moves later). The placement fields and every sound's length, peak and band: guide audio sound.",
    fields: {
      sound: { type: 'string', description: "the sound effect's id" },
      ...PLACE,
      gainDb: num('dB relative to the sound (default 0)', -60, 12),
      mode: oneOf(['insert', 'overlay'], 'default insert'),
    },
    required: ['sound'],
    example: '{"op":"insertSound","sound":"whoosh","at":3.5,"align":"peak"}',
  },
  insertSynth: {
    group: 'sound',
    note: 'Place a synthesized sound (`recipe` with its `params`) at `at` seconds; `mode` overlay by default (nothing moves). The recipes, their parameters and the placement fields: guide audio sound.',
    fields: {
      recipe: oneOf(SYNTH_RECIPE_NAMES, 'the recipe'),
      // each recipe checks its own parameters; the hosts' guide adds their schema (soundGuide)
      params: { type: 'object', description: "the recipe's parameters (guide audio sound)" },
      ...PLACE,
      gainDb: num("the dry sound's peak, dBFS (default -6)", -60, 12),
      mode: oneOf(['insert', 'overlay'], 'default overlay'),
    },
    required: ['recipe'],
    example:
      '{"op":"insertSynth","recipe":"impact","at":2,"params":{"freq":80,"toFreq":40},"reverbSend":0.3}',
  },
}

type SoundOpName = keyof typeof SOUND_OPS
export const isSoundOp = (name: string): name is SoundOpName => name in SOUND_OPS

/** what the CLI and the agent surface know of the sounds, for the guide */
export interface SoundGuide {
  /** each built-in's length and peak (s) and band (Hz) */
  meta?: Readonly<
    Record<string, { seconds: number; peak: number; band: readonly [number, number] }>
  >
  /** one line per recipe: its parameters and defaults */
  recipes?: readonly string[]
  /** the sound ops' full notes (./ops-sound-guide) */
  notes?: Readonly<Record<string, string>>
  /** every parameter some recipe takes, for insertSynth's schema (./ops-sound-guide) */
  params?: Readonly<Record<string, JsonSchema>>
}

/** an op's note with what the host passed: the recipes, or the built-ins' metadata */
export function soundNote(
  op: string,
  note: string | undefined,
  guide?: SoundGuide,
): string | undefined {
  note = guide?.notes?.[op] ?? note
  if (op === 'insertSynth' && guide?.recipes?.length)
    return `${note} Recipes: ${guide.recipes.join('; ')}.`
  if (op === 'insertSound' && guide?.meta) {
    const list = Object.entries(guide.meta).map(
      ([id, m]) => `${id} ${m.seconds}/${m.peak} s, ${m.band[0]}–${m.band[1]} Hz`,
    )
    return `${note} The sounds (length/peak, band): ${list.join('; ')}.`
  }
  return note
}
