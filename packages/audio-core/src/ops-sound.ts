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

const HZ: JsonSchema = { anyOf: [{ type: 'number' }, { type: 'string' }] }
const LIST: JsonSchema = { type: 'array', items: { type: 'number' } }
/** every parameter some recipe takes; each recipe checks its own (guide sound lists them) */
const PARAMS: Record<string, JsonSchema> = {
  freq: HZ,
  toFreq: HZ,
  glide: { type: 'number' },
  curve: { type: 'string', enum: ['linear', 'exp', 'smooth'] },
  harmonics: LIST,
  attack: { type: 'number' },
  decay: { type: 'number' },
  length: { type: 'number' },
  release: { type: 'number' },
  vibratoHz: { type: 'number' },
  vibratoCents: { type: 'number' },
  amHz: { type: 'number' },
  amDepth: { type: 'number' },
  filter: { type: 'string', enum: ['band', 'low', 'high'] },
  q: { type: 'number' },
  partials: { type: 'array', items: LIST },
  ratios: LIST,
  amps: LIST,
  pitchDecay: { type: 'number' },
  noiseLow: HZ,
  noiseHigh: HZ,
  noiseDecay: { type: 'number' },
  noiseLevel: { type: 'number' },
}

const PLACE: Record<string, JsonSchema> = {
  track: text('track id from audio_read (default: the selected track, else the first)'),
  at: num('where, seconds (default: the cursor)', 0),
  align: oneOf(['onset', 'peak', 'end'], 'what lands on at (default onset)'),
  pan: num('-1 left to 1 right (stereo only)', -1, 1),
  vary: num('0 to 1: seeded small level, pitch and pan variation', 0, 1),
  seed: { type: 'integer', description: 'the randomness (default: from the op)', minimum: 0 },
  reverbSend: num('0 to 1: the clip carries its own reverb tail', 0, 1),
  name: text("the new track's name, when there is no track"),
}

const PLACEMENT =
  "Placement: `align` onset|peak|end puts the clip's start, its peak (the energy centre of its loudest 10 ms) or its end on `at`; a start before 0 drops the part before 0. `pan` (stereo documents) keeps the near side's level. `vary` v changes the level by up to ±2·v dB, the pitch by ±40·v cents and the pan by ±0.15·v, seeded by `seed` (default: from the op itself, so another `at` varies). `reverbSend` s adds s × a fixed room's reverb, 1.5 s longer. `mode` overlay mixes the clip on top (nothing moves); insert moves what follows later. Overlapping clips sum: check for clipping."

export const SOUND_OPS = {
  insertSound: {
    group: 'sound',
    note: `Place a built-in sound effect (\`sound\`, its id) as a clip at \`at\` seconds (default: the cursor) on the track (default: the selected one); \`mode\` insert by default: what follows moves later; the clip is selected. \`gainDb\` is relative to the sound's own level (default 0; they are made at -16 LUFS). In a document without tracks it goes on a new track named \`name\` (default: the sound's name). ${PLACEMENT}`,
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
    note: `Place a synthesized sound: \`recipe\` (tone, noise, pluck, bell, impact, tick) with its \`params\` (each recipe takes its own; defaults sound right alone; frequencies in Hz, or a note name "A4" or MIDI number "69" as a string), the same placement fields as insertSound; \`mode\` overlay by default (nothing moves); \`gainDb\` is the dry sound's peak in dBFS (default -6). In a document without tracks it goes on a new track named \`name\` (default: the recipe). ${PLACEMENT} A film's sound in one batch over the rendered score (music_conform, then music_render): one insertSynth per event at its time (a swell into a cut with align peak), gate for a held silence before a lock-up, setLength to the film's length, then loudnessMatch with truePeakCeilingDb.`,
    fields: {
      recipe: oneOf(SYNTH_RECIPE_NAMES, 'the recipe'),
      params: {
        type: 'object',
        description: "the recipe's parameters (guide sound lists them with their defaults)",
        properties: PARAMS,
      },
      ...PLACE,
      gainDb: num("the dry sound's peak, dBFS (default -6)", -60, 12),
      mode: oneOf(['insert', 'overlay'], 'default overlay'),
    },
    required: ['recipe'],
    example:
      '{"op":"insertSynth","recipe":"impact","at":2,"params":{"freq":80,"toFreq":40},"reverbSend":0.3}',
  },
}

export type SoundOpName = keyof typeof SOUND_OPS
export const isSoundOp = (name: string): name is SoundOpName => name in SOUND_OPS

/** what the CLI and the agent surface know of the sounds, for the guide */
export interface SoundGuide {
  /** each built-in's length and peak (s) and band (Hz) */
  meta?: Readonly<
    Record<string, { seconds: number; peak: number; band: readonly [number, number] }>
  >
  /** one line per recipe: its parameters and defaults */
  recipes?: readonly string[]
}

/** an op's note with what the host passed: the recipes, or the built-ins' metadata */
export function soundNote(
  op: string,
  note: string | undefined,
  guide?: SoundGuide,
): string | undefined {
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
