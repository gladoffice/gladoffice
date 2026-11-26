// SPDX-License-Identifier: Apache-2.0
/**
 * A synthesized sound as a video's clip (docs/spec/sound-effects.md, Synthesized clips in a
 * video; docs/spec/video.md, 1): the clip's sound rendered (`renderSynthClip`), and an
 * `insertSynth` op turned into the clip (`synthClipFromOp`) with the op's placement rules.
 * Pure; loaded by the hosts on use, as it carries the recipes' synthesizer.
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import { peakFrame } from '@gladoffice/music-core/sfx-measure'
import { renderSynth } from '@gladoffice/music-core/sfx-synth'
import { validSynthParams } from '@gladoffice/music-core/sfx-synth-check'
import type { Channels } from './model'
import { panned, seedOf } from './sound-shape'
import { inSynthRange, type AudioSynth, type SynthRecipe } from './synth-clip'

/**
 * The clip's sound at `rate`: the recipe rendered with its seed, its peak at `gainDb` dBFS;
 * one channel when centred, else two by the Pan law (sound-effects.md, Placement fields);
 * one silent sample when the recipe refuses its parameters.
 */
export function renderSynthClip(synth: AudioSynth, rate: number): Channels {
  // a file's reader checks only the shape: parameters its recipe refuses sound as silence
  if (!validSynthParams(synth.recipe, synth.params)) return [new Float32Array(1)]
  const mono = renderSynth(synth.recipe, synth.params ?? {}, rate, synth.seed)
  const gain = 10 ** (synth.gainDb / 20)
  for (let i = 0; i < mono.length; i++) mono[i] = mono[i]! * gain
  return synth.pan ? panned(mono, Math.max(-1, Math.min(1, synth.pan))) : [mono]
}

/** the rate a clip is measured at */
const RATE = 48_000
const ALIGNS = ['onset', 'peak', 'end']
/** what an op may hold; the rest is refused */
const FIELDS = new Set(['op', 'recipe', 'params', 'seed', 'gainDb', 'pan', 'at', 'align', 'name'])
/** fields an op of the Audio editor has and a clip does not keep */
const NO_PLACE: Record<string, string> = {
  vary: 'a clip keeps no variation: give its seed, gainDb and pan',
  reverbSend: 'a clip carries no reverb tail',
  mode: 'a clip overlays the lane; nothing moves',
  track: 'a clip is on the Sound effects lane',
}

const refuse = (message: string) => new OpError(message, 'op_rejected')
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** what `synthClipFromOp` gives: the clip's fields but its id, lane and `src` */
export interface SynthClipFields {
  /** ms on the video's clock */
  start: number
  /** ms: the sound's length (after `offset`) */
  duration: number
  /** ms dropped from the head, when the sound would start before 0 */
  offset?: number
  synth: AudioSynth
  name: string
}

/**
 * An `insertSynth` op `{recipe, params?, seed?, gainDb?, pan?, at, align?, name?}` as a
 * video's clip: the sound rendered at 48 kHz, its onset, peak or end on `at` seconds;
 * whole ms. Throws an `OpError` for a field a clip has no place for (`vary`, `reverbSend`,
 * `mode`, `track`) and for a value out of its range.
 */
export function synthClipFromOp(op: Record<string, unknown>): SynthClipFields {
  if (op.op !== undefined && op.op !== 'insertSynth')
    throw refuse(`op: only insertSynth is a synthesized clip (got ${JSON.stringify(op.op)})`)
  for (const key of Object.keys(op)) {
    if (NO_PLACE[key]) throw refuse(`${key}: ${NO_PLACE[key]}`)
    if (!FIELDS.has(key))
      throw refuse(`${key}: an insertSynth clip takes ${[...FIELDS].join(', ')}`)
  }
  const { at, align = 'onset', gainDb = -6, pan, seed, params, name } = op
  if (!finite(at) || at < 0) throw refuse('at: seconds, 0 or more')
  if (!ALIGNS.includes(align as string)) throw refuse(`align: one of ${ALIGNS.join(', ')}`)
  if (!inSynthRange('gainDb', gainDb)) throw refuse('gainDb: from -60 to 12 (dBFS)')
  if (pan !== undefined && !inSynthRange('pan', pan)) throw refuse('pan: from -1 to 1')
  if (seed !== undefined && !(Number.isInteger(seed) && (seed as number) >= 0))
    throw refuse('seed: a whole number, 0 or more')
  if (
    params !== undefined &&
    (typeof params !== 'object' || params === null || Array.isArray(params))
  )
    throw refuse('params: an object of the recipe parameters')
  if (name !== undefined && typeof name !== 'string') throw refuse('name: a text')
  const recipe = op.recipe as SynthRecipe
  // the seed insertSynth takes: the op's own, else the hash of the op (with its `op`)
  const own = seedOf({ ...op, op: 'insertSynth' })
  const mono = renderSynth(recipe, (params ?? {}) as Record<string, unknown>, RATE, own)
  const length = (mono.length / RATE) * 1000
  const point =
    align === 'peak' ? (peakFrame(mono, RATE) / RATE) * 1000 : align === 'end' ? length : 0
  let start = Math.round(at * 1000 - point)
  let duration = Math.ceil(length)
  let offset: number | undefined
  if (start < 0) {
    offset = -start
    duration -= offset
    start = 0
  }
  if (!(duration > 0)) throw refuse('at: the whole sound would be before 0')
  const synth: AudioSynth = {
    recipe,
    ...(params !== undefined ? { params: params as AudioSynth['params'] } : {}),
    seed: own,
    gainDb,
    ...(pan ? { pan } : {}),
  }
  return {
    start,
    duration,
    ...(offset ? { offset } : {}),
    synth,
    name: (name as string | undefined) || recipe[0]!.toUpperCase() + recipe.slice(1),
  }
}
