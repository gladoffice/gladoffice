// SPDX-License-Identifier: Apache-2.0
/**
 * The sound ops' full notes and insertSynth's parameter schema (docs/spec/sound-effects.md,
 * What the agent sees), for the hosts that load later (the CLI, the agent surface): they pass
 * `soundGuide(...)` to `audioOpCatalogBody` (`./ops-catalog`). Kept out of `./ops-sound`,
 * which the editor's first open carries without notes; each recipe checks its own parameters
 * anyway.
 */
import type { JsonSchema } from '@gladoffice/platform/op-catalog'
import type { SoundGuide } from './ops-sound'

const n = (description: string, minimum: number, maximum: number): JsonSchema => ({
  type: 'number',
  description,
  minimum,
  maximum,
})
const hz = (description: string): JsonSchema => ({
  anyOf: [{ type: 'number', minimum: 20, maximum: 20000 }, { type: 'string' }],
  description: `${description}: Hz, 20 to 20000, or a note name ("A4") or MIDI number ("69") as a string`,
})
const list = (description: string): JsonSchema => ({
  type: 'array',
  items: { type: 'number' },
  description,
})
/** every parameter some recipe takes; each recipe checks its own (guide sound lists them) */
const PARAMS: Record<string, JsonSchema> = {
  freq: hz('the frequency (tone, filter centre, partials)'),
  toFreq: hz('the frequency the glide ends on'),
  glide: n('seconds the glide from freq to toFreq takes, 0 to 10', 0, 10),
  curve: { type: 'string', enum: ['linear', 'exp', 'smooth'], description: "the glide's shape" },
  harmonics: list('amplitudes of harmonics 1, 2, …, each 0 to 1, at most 16'),
  attack: n('seconds of the rise, 0 to 10', 0, 10),
  decay: n('seconds of the decay time constant, 0 to 30 (0 holds)', 0, 30),
  length: n('seconds the sound lasts, 0.005 to 20', 0.005, 20),
  release: n('seconds of the fade at the end, 0 to 2', 0, 2),
  vibratoHz: n('vibrato rate, Hz, 0 to 40', 0, 40),
  vibratoCents: n('vibrato depth, cents, 0 to 1200', 0, 1200),
  amHz: n('tremolo or flutter rate, Hz, 0 to 200', 0, 200),
  amDepth: n('tremolo or flutter depth, a fraction 0 to 1', 0, 1),
  filter: { type: 'string', enum: ['band', 'low', 'high'], description: 'the noise filter' },
  q: n("the band filter's Q, a ratio 0.3 to 30", 0.3, 30),
  partials: {
    type: 'array',
    items: { type: 'array', items: { type: 'number' } },
    description: '[ratio 0.1 to 40, amplitude 0 to 1, decay seconds 0.001 to 30] each, at most 16',
  },
  ratios: list('the frequency ratio of each partial, 0.1 to 40, at most 16'),
  amps: list('amplitudes, each 0 to 1, at most 16'),
  pitchDecay: n('seconds of the pitch fall time constant, 0.001 to 30', 0.001, 30),
  noiseLow: hz("the crack's or tick's noise band, low edge"),
  noiseHigh: hz("the crack's or tick's noise band, high edge"),
  noiseDecay: n('seconds of the noise decay time constant, 0 to 30', 0, 30),
  noiseLevel: n('the noise level, a factor 0 to 2', 0, 2),
}

const PLACEMENT =
  "Placement: `align` onset|peak|end puts the clip's start, its peak (the energy centre of its loudest 10 ms) or its end on `at`; a start before 0 drops the part before 0. `pan` (stereo documents) keeps the near side's level. `vary` v changes the level by up to ±2·v dB, the pitch by ±40·v cents and the pan by ±0.15·v, seeded by `seed` (default: from the op itself, so another `at` varies). `reverbSend` s adds s × a fixed room's reverb, 1.5 s longer. `mode` overlay mixes the clip on top (nothing moves); insert moves what follows later. Overlapping clips sum: check for clipping."

const GLADSOUND =
  'A .gladsound `document` is a sound as 1 to 32 layers of the insertSynth recipes: {"meta":{"title":"Drop"},"seconds":0.6,"loop":false,"seed":1,"layers":[{"recipe":"tone","at":0,"gainDb":0,"params":{"freq":400,"toFreq":1200,"decay":0.05},"repeat":{"count":3,"every":0.15,"jitter":0.2,"stepDb":-6,"varyDb":1,"varyCents":40}}]}; only layers and each recipe are required. gainDb is a layer\'s peak against the others; the whole is made at -16 LUFS. audio_read gives it back as clips[].gladsound; to change it, send it whole with replaceSound. A .gladsound file is made by insertSound as the first op on a new .gladsound path.'

const NOTES = {
  insertSound: `Place a built-in sound effect (\`sound\`, its id) or one of your own (\`document\`) as a clip at \`at\` seconds (default: the cursor) on the track (default: the selected one); \`mode\` insert by default: what follows moves later; the clip is selected. \`gainDb\` is relative to the sound's own level (default 0; they are made at -16 LUFS). In a document without tracks it goes on a new track named \`name\` (default: the sound's name). ${PLACEMENT} ${GLADSOUND}`,
  insertSynth: `Place a synthesized sound: \`recipe\` (tone, noise, pluck, bell, impact, tick) with its \`params\` (each recipe takes its own; defaults sound right alone; frequencies in Hz, or a note name "A4" or MIDI number "69" as a string), the same placement fields as insertSound; \`mode\` overlay by default (nothing moves); \`gainDb\` is the dry sound's peak in dBFS (default -6). In a document without tracks it goes on a new track named \`name\` (default: the recipe). ${PLACEMENT} A film's sound in one batch over the rendered score (music_conform, then music_render): one insertSynth per event at its time (a swell into a cut with align peak), gate for a held silence before a lock-up, setLength to the film's length, then loudnessMatch with truePeakCeilingDb.`,
}

/** the guide the hosts pass: the full notes and parameters with the built-ins' metadata and the recipes */
export const soundGuide = (meta: SoundGuide['meta'], recipes: readonly string[]): SoundGuide => ({
  meta,
  recipes,
  notes: NOTES,
  params: PARAMS,
})
