// SPDX-License-Identifier: Apache-2.0
/**
 * The built-in sounds (docs/spec/sound-effects.md), made by recipes: rendered on demand (a
 * loop finished as a loop, `loop.ts`), cached per id and rate, and written as WAV files that
 * say which sound they are. The first 101 sounds' recipes are here, the later ones' load by
 * group: `loadSfx` first, then render. No DOM, no Web Audio: the editor plays what this renders.
 */
import { hash32, mulberry32 } from '../synth/prng'
import { encodeWav, wavInfo } from '../wav'
import { CEILING, TARGET_LUFS, finish, laptopLoudness, loudness, type Signal } from './dsp'
import { FIRST } from './first'
import { SFX_GROUPS } from './groups'
import { SFX_FILE_RATE, SFX_IDS, isSfxId, type SfxId } from './ids'
import type { SfxInfo } from './list'
import { finishLoop } from './loop'
import { RECIPES } from './recipes'
import { SFX1_MODULES } from './sfx1/recipes'
import type { Sfx1Info, Sfx1Recipe } from './sfx1/types'
import { SFX2_LOADERS } from './sfx2/load'

export { SFX_FILE_RATE, SFX_IDS, isSfxId, type SfxId }
export { laptopLoudness, loudness }
export const SFX_TARGET_LUFS = TARGET_LUFS
export const SFX_CEILING = CEILING

/** the sounds that can be rendered now */
const loaded = new Map<string, { info: SfxInfo; recipe: Sfx1Recipe }>(
  FIRST.map((info) => [info.id, { info, recipe: RECIPES[info.id] }]),
)
const add = (sounds: readonly { info: Sfx1Info; recipe: Sfx1Recipe }[]) => {
  for (const { info, recipe } of sounds)
    loaded.set(info.id, { info: { file: `${info.id}.wav`, ...info } as SfxInfo, recipe })
}
add(Object.values(SFX1_MODULES))

/**
 * Loads the recipes of these sounds' groups; every caller of `renderSfx`, `sfxWav` and
 * `sfxInfo` awaits it first. An id that is no built-in sound's is passed over.
 */
export async function loadSfx(ids: Iterable<unknown>): Promise<void> {
  const groups = new Set<string>()
  for (const id of ids) {
    if (!isSfxId(id) || loaded.has(id)) continue
    for (const [group, of] of Object.entries(SFX_GROUPS))
      if ((of as readonly string[]).includes(id)) groups.add(group)
  }
  await Promise.all([...groups].map(async (group) => add(await SFX2_LOADERS[group]!())))
}

function need(id: SfxId) {
  const sound = loaded.get(id)
  if (!sound) throw new Error(`the sound "${id}" is not loaded`)
  return sound
}

/** a loaded sound's entry in the list (`list.ts` has every sound's) */
export const sfxInfo = (id: SfxId): SfxInfo => need(id).info

/** exactly `n` samples of a recipe's signal */
function exact(signal: Signal, n: number): Signal {
  if (signal.length === n) return signal
  const out = new Float64Array(n)
  out.set(signal.subarray(0, n))
  return out
}

const cache = new Map<string, Float32Array>()

/**
 * The loaded sound `id` as mono samples at `sampleRate`, the same every time. The result is
 * cached and shared: callers must not change it (`cache: false` renders a fresh copy).
 */
export function renderSfx(
  id: SfxId,
  sampleRate = 44_100,
  options: { cache?: boolean } = {},
): Float32Array {
  const key = `${id}@${sampleRate}`
  const kept = options.cache === false ? undefined : cache.get(key)
  if (kept) return kept
  const rng = mulberry32(hash32(`sfx:${id}`))
  const { info, recipe } = need(id)
  const length = Math.max(1, Math.round(info.seconds * sampleRate))
  const raw = exact(recipe(sampleRate, rng, info.seconds), length)
  const out = info.loop ? finishLoop(raw, sampleRate) : finish(raw, sampleRate)
  if (options.cache !== false) cache.set(key, out)
  return out
}

/** `renderSfx` once the sound's recipe is there */
export async function sfxSamples(id: SfxId, sampleRate: number): Promise<Float32Array> {
  await loadSfx([id])
  return renderSfx(id, sampleRate)
}

const SOFTWARE = 'GladOffice'
const MARK = 'gladoffice-sfx:'

/**
 * the sound as the WAV file written into documents: 16-bit mono at SFX_FILE_RATE, marked; a
 * new Audio document from the sound effects library takes it at `rate` (libraries.md, 4)
 */
export function sfxWav(id: SfxId, rate: number = SFX_FILE_RATE): Uint8Array {
  return encodeWav([renderSfx(id, rate)], rate, 16, {
    ISFT: SOFTWARE,
    ICMT: MARK + id,
  })
}

/** the GladOffice sound a WAV file says it is (sfxWav's mark), or null */
export function sfxFromWav(bytes: Uint8Array): SfxId | null {
  const info = wavInfo(bytes)
  if (info.ISFT !== SOFTWARE || !info.ICMT?.startsWith(MARK)) return null
  const id = info.ICMT.slice(MARK.length)
  return isSfxId(id) ? id : null
}
