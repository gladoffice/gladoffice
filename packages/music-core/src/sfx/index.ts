// SPDX-License-Identifier: Apache-2.0
/**
 * Sound effects for slides (docs/spec/sound-effects.md): 22 sounds, 17 made by recipes
 * (rendered on demand, cached per id and rate) and 5 recorded (CC0 files in assets/sfx,
 * fetched on demand: never inside a JS chunk). Each is written as a WAV file that says
 * which sound it is. No DOM, no Web Audio: the editor plays what this renders or loads.
 */
import { hash32, mulberry32 } from '../synth/prng'
import { encodeWav, wavInfo } from '../wav'
import { CEILING, TARGET_LUFS, finish, laptopLoudness, loudness } from './dsp'
import { SFX_FILE_RATE, isRecorded, isSfxId, sfxInfo, type SfxId } from './ids'
import { recipe } from './recipes'

export {
  SFX,
  SFX_FILE_RATE,
  SFX_IDS,
  isRecorded,
  isSfxId,
  sfxInfo,
  type SfxId,
  type SfxInfo,
} from './ids'
export { laptopLoudness, loudness }
export const SFX_TARGET_LUFS = TARGET_LUFS
export const SFX_CEILING = CEILING

const cache = new Map<string, Float32Array>()

/**
 * A synthesized sound `id` as mono samples at `sampleRate`, the same every time (a
 * recorded one throws: load its file). The result is cached and shared: callers must not
 * change it (`cache: false` renders a fresh copy).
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
  const out = finish(recipe(id, sampleRate, rng, sfxInfo(id).seconds), sampleRate)
  if (options.cache !== false) cache.set(key, out)
  return out
}

const SOFTWARE = 'GladOffice'
const MARK = 'gladoffice-sfx:'

/**
 * The recorded sounds' files, as URLs the bundler emits as assets of our own origin (a
 * literal per file, so it can see them); Node (tests, tools) reads them from disk.
 */
const FILES: Partial<Record<SfxId, { ogg: URL; wav: URL }>> = {
  applause: {
    ogg: new URL('../../assets/sfx/applause.ogg', import.meta.url),
    wav: new URL('../../assets/sfx/applause.wav', import.meta.url),
  },
  camera: {
    ogg: new URL('../../assets/sfx/camera.ogg', import.meta.url),
    wav: new URL('../../assets/sfx/camera.wav', import.meta.url),
  },
  'cash-register': {
    ogg: new URL('../../assets/sfx/cash-register.ogg', import.meta.url),
    wav: new URL('../../assets/sfx/cash-register.wav', import.meta.url),
  },
  hammer: {
    ogg: new URL('../../assets/sfx/hammer.ogg', import.meta.url),
    wav: new URL('../../assets/sfx/hammer.wav', import.meta.url),
  },
  'page-turn': {
    ogg: new URL('../../assets/sfx/page-turn.ogg', import.meta.url),
    wav: new URL('../../assets/sfx/page-turn.wav', import.meta.url),
  },
}

/** a recorded sound's file: Ogg Opus for the app, the marked WAV for documents */
export function sfxFileUrl(id: SfxId, kind: 'ogg' | 'wav'): URL | null {
  return FILES[id]?.[kind] ?? null
}

/** a file's bytes: fetched in a browser or worker, read from disk under Node */
export async function fetchSfxFile(url: URL): Promise<Uint8Array> {
  if (url.protocol === 'file:') {
    const fs = (await import(/* @vite-ignore */ `node:${'fs/promises'}`)) as {
      readFile(path: URL): Promise<Uint8Array>
    }
    return new Uint8Array(await fs.readFile(url))
  }
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url.pathname}: ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

const recorded = new Map<SfxId, Promise<Uint8Array>>()
const loaded = new Map<SfxId, Uint8Array>()

/** load the recorded sounds among `ids`, so `sfxWav` has them (once each) */
export async function preloadSfx(ids: Iterable<SfxId>): Promise<void> {
  await Promise.all(
    [...new Set(ids)].filter(isRecorded).map((id) => {
      let found = recorded.get(id)
      if (!found) {
        found = fetchSfxFile(FILES[id]!.wav).then((bytes) => (loaded.set(id, bytes), bytes))
        recorded.set(id, found)
        found.catch(() => recorded.delete(id))
      }
      return found
    }),
  )
}

/**
 * The sound as the WAV file written into documents: 16-bit mono at SFX_FILE_RATE, marked
 * with its id. A recorded sound must have been loaded (`preloadSfx`).
 */
export function sfxWav(id: SfxId): Uint8Array {
  if (isRecorded(id)) {
    const bytes = loaded.get(id)
    if (!bytes) throw new Error(`the recorded sound ${id} is not loaded: await preloadSfx first`)
    return bytes
  }
  return encodeWav([renderSfx(id, SFX_FILE_RATE)], SFX_FILE_RATE, 16, {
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
