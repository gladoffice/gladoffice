// SPDX-License-Identifier: Apache-2.0
/**
 * Sound effects for slides (docs/spec/sound-effects.md): 101 sounds made by recipes,
 * rendered on demand (a loop finished as a loop, `loop.ts`), cached per id and rate, and written as WAV files that say which
 * sound they are. No DOM, no Web Audio: the editor plays what this renders.
 */
import { hash32, mulberry32 } from '../synth/prng'
import { encodeWav, wavInfo } from '../wav'
import { CEILING, TARGET_LUFS, finish, laptopLoudness, loudness } from './dsp'
import { SFX_FILE_RATE, isSfxId, sfxInfo, type SfxId } from './ids'
import { finishLoop } from './loop'
import { recipe } from './recipes'

export { SFX, SFX_FILE_RATE, SFX_IDS, isSfxId, sfxInfo, type SfxId, type SfxInfo } from './ids'
export { laptopLoudness, loudness }
export const SFX_TARGET_LUFS = TARGET_LUFS
export const SFX_CEILING = CEILING

const cache = new Map<string, Float32Array>()

/**
 * The sound `id` as mono samples at `sampleRate`, the same every time. The result is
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
  const info = sfxInfo(id)
  const raw = recipe(id, sampleRate, rng, info.seconds)
  const out = info.loop ? finishLoop(raw, sampleRate) : finish(raw, sampleRate)
  if (options.cache !== false) cache.set(key, out)
  return out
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
