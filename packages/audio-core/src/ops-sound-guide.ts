// SPDX-License-Identifier: Apache-2.0
/**
 * The sound ops' full notes and insertSynth's parameter schema (docs/spec/sound-effects.md,
 * What the agent sees), for the hosts that load later (the CLI, the agent surface): they pass
 * `soundGuide(...)` to `audioOpCatalogBody`. Kept out of `./ops-sound`, which the editor's
 * first open carries with only short notes; each recipe checks its own parameters anyway.
 */
import type { JsonSchema } from '@gladoffice/platform/op-catalog'
import type { SoundGuide } from './ops-sound'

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

const PLACEMENT =
  "Placement: `align` onset|peak|end puts the clip's start, its peak (the energy centre of its loudest 10 ms) or its end on `at`; a start before 0 drops the part before 0. `pan` (stereo documents) keeps the near side's level. `vary` v changes the level by up to ±2·v dB, the pitch by ±40·v cents and the pan by ±0.15·v, seeded by `seed` (default: from the op itself, so another `at` varies). `reverbSend` s adds s × a fixed room's reverb, 1.5 s longer. `mode` overlay mixes the clip on top (nothing moves); insert moves what follows later. Overlapping clips sum: check for clipping."

const NOTES = {
  insertSound: `Place a built-in sound effect (\`sound\`, its id) as a clip at \`at\` seconds (default: the cursor) on the track (default: the selected one); \`mode\` insert by default: what follows moves later; the clip is selected. \`gainDb\` is relative to the sound's own level (default 0; they are made at -16 LUFS). In a document without tracks it goes on a new track named \`name\` (default: the sound's name). ${PLACEMENT}`,
  insertSynth: `Place a synthesized sound: \`recipe\` (tone, noise, pluck, bell, impact, tick) with its \`params\` (each recipe takes its own; defaults sound right alone; frequencies in Hz, or a note name "A4" or MIDI number "69" as a string), the same placement fields as insertSound; \`mode\` overlay by default (nothing moves); \`gainDb\` is the dry sound's peak in dBFS (default -6). In a document without tracks it goes on a new track named \`name\` (default: the recipe). ${PLACEMENT} A film's sound in one batch over the rendered score (music_conform, then music_render): one insertSynth per event at its time (a swell into a cut with align peak), gate for a held silence before a lock-up, setLength to the film's length, then loudnessMatch with truePeakCeilingDb.`,
}

/** the guide the hosts pass: the full notes and parameters with the built-ins' metadata and the recipes */
export const soundGuide = (meta: SoundGuide['meta'], recipes: readonly string[]): SoundGuide => ({
  meta,
  recipes,
  notes: NOTES,
  params: PARAMS,
})
