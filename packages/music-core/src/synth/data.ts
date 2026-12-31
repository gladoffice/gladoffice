// SPDX-License-Identifier: Apache-2.0
/**
 * Data files voices need (docs/spec/music.md, Realism): spectral models, body responses
 * and the like live in `packages/music-core/models/` and are loaded on demand, never part
 * of a JS chunk. The host says where the bytes come from (`setDataSource`), `loadData`
 * fetches a file once, and `dataOf` hands a voice the bytes or throws a clear error if
 * nobody loaded them.
 */

export type DataSource = (file: string) => Promise<Uint8Array>

const loaded = new Map<string, Uint8Array>()
const pending = new Map<string, Promise<Uint8Array>>()
let source: DataSource | null = null

/** Where data files come from: `load('piano.bin')` resolves to the bytes of `models/piano.bin`. */
export function setDataSource(load: DataSource) {
  source = load
}

/** Keeps a file's bytes under its name (replacing earlier ones). */
export function registerData(file: string, bytes: Uint8Array) {
  loaded.set(file, bytes)
}

export const isDataLoaded = (file: string) => loaded.has(file)

/** The English words, "word codes" a line: a module, not a file, as the robot voice (packages/tts) has them too. */
export const LEXICON = 'lexicon-en'
const fetchLexicon = async () =>
  new TextEncoder().encode((await import('../sing/lexicon-en.json')).default.words)

/** Fetches a file through the source once; later calls share the same promise. */
export function loadData(file: string): Promise<Uint8Array> {
  const done = loaded.get(file)
  if (done) return Promise.resolve(done)
  let promise = pending.get(file)
  if (!promise) {
    const load = file === LEXICON ? fetchLexicon : source
    if (!load) return Promise.reject(new Error(`data file "${file}": no data source set`))
    promise = load(file)
      .then((bytes) => (registerData(file, bytes), bytes))
      .finally(() => pending.delete(file))
    pending.set(file, promise)
  }
  return promise
}

class DataNotLoadedError extends Error {
  constructor(file: string) {
    super(`data file "${file}" is not loaded: await loadDataFor(doc) before rendering`)
  }
}

/** A loaded file's bytes, or a clear error naming what to call first. */
export function dataOf(file: string): Uint8Array {
  const bytes = loaded.get(file)
  if (!bytes) throw new DataNotLoadedError(file)
  return bytes
}
