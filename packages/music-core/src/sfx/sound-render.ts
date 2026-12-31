// SPDX-License-Identifier: Apache-2.0
/**
 * Renders a `.gladsound` (docs/spec/sound-effects.md, .gladsound documents › Rendering): each
 * hit of each layer is a recipe's sound with a seed of its own, summed, then finished as every
 * built-in sound is.
 */
import { hash32, mulberry32 } from '../synth/prng'
import { encodeWav } from '../wav'
import { finish } from './dsp'
import { finishLoop } from './loop'
import { renderSynth } from './synth'
import { resolveSynth } from './synth-check'
import { synthSeconds } from './synth-seconds'
import {
  isKnownRecipe,
  knownParams,
  readSoundFile,
  SOUND_LIMITS,
  type SoundFile,
} from './sound-file'
import type { SynthRecipe } from './synth-spec'

/** the rate a sound file is made at where it stands for a file of samples */
export const SOUND_FILE_RATE = 48_000

interface Hit {
  recipe: SynthRecipe
  params: Record<string, unknown>
  at: number
  /** seconds */
  length: number
  db: number
  cents: number
  seed: number
}

/** every hit of the sound's layers, in the file's order */
function hitsOf(sound: SoundFile): Hit[] {
  const seed = sound.seed ?? 0
  return sound.layers.flatMap((layer, i) => {
    const { recipe, repeat } = layer
    if (!isKnownRecipe(recipe)) return []
    const params = knownParams(layer, recipe)
    const length = synthSeconds(recipe, resolveSynth(recipe, params))
    return Array.from({ length: repeat?.count ?? 1 }, (_, k): Hit => {
      // always three numbers, so that turning one variation on leaves the others as they were
      const rng = mulberry32(hash32(`vary:${i}:${k}`, seed))
      const [u, v, w] = [rng.next() * 2 - 1, rng.next() * 2 - 1, rng.next() * 2 - 1]
      const every = repeat?.every ?? 0
      return {
        recipe,
        params,
        at: Math.max(0, (layer.at ?? 0) + k * every + (u * (repeat?.jitter ?? 0) * every) / 2),
        length,
        db: (layer.gainDb ?? 0) + k * (repeat?.stepDb ?? 0) + v * (repeat?.varyDb ?? 0),
        cents: w * (repeat?.varyCents ?? 0),
        seed: hash32(`noise:${i}:${k}`, seed),
      }
    })
  })
}

/** the sound's length: its own, else the end of its last hit */
const secondsOf = (sound: SoundFile, hits: readonly Hit[]): number =>
  sound.seconds ??
  Math.min(
    SOUND_LIMITS.seconds[1],
    Math.max(SOUND_LIMITS.seconds[0], ...hits.map((hit) => hit.at + hit.length)),
  )

/** the sound as mono samples at `rate`: the same for the same document and rate */
export function renderSoundFile(sound: SoundFile, rate = SOUND_FILE_RATE): Float32Array {
  const hits = hitsOf(sound)
  const out = new Float64Array(Math.max(1, Math.round(secondsOf(sound, hits) * rate)))
  for (const hit of hits) {
    const start = Math.round(hit.at * rate)
    if (start >= out.length && !sound.loop) continue
    const x = renderSynth(hit.recipe, hit.params, rate, hit.seed, 2 ** (hit.cents / 1200))
    const gain = 10 ** (hit.db / 20)
    // a loop is a circle: what passes the end sounds on at the start
    const end = sound.loop ? x.length : Math.min(x.length, out.length - start)
    for (let i = 0; i < end; i++) out[(start + i) % out.length]! += x[i]! * gain
  }
  return sound.loop ? finishLoop(out, rate) : finish(out, rate)
}

/** a `.gladsound`'s bytes as a WAV file's, for a document that holds only sound files */
export const soundFileWav = (bytes: Uint8Array): Uint8Array =>
  encodeWav([renderSoundFile(readSoundFile(bytes).sound)], SOUND_FILE_RATE)
