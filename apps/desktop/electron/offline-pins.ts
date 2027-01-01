// SPDX-License-Identifier: Apache-2.0
// The pinned list as the main process holds it (docs/spec/desktop.md, Offline mode, The list off
// the main process). Parsing the 11 MB list, making an object per URL and matching the kept
// files held the main process for one to two and a half seconds, and even a parsed list or its
// strings cost 45–100 ms to receive from a worker, so a worker thread does all of it and hands
// over typed arrays alone (transferred, not copied). A URL is found by binary search over the
// sorted keys, and what is kept is one flag per file.
import { readFileSync, readdirSync } from 'node:fs'
import { Worker } from 'node:worker_threads'

/** `dist/desktop-offline.json` (scripts/offline-list.mjs) */
export interface OfflineList {
  version: 1
  /** the picture sites' origins: their large pictures are left out of Essentials */
  pictures: string[]
  /** each pinned URL (origin and path) with its size and SHA-256 */
  files: Record<string, [number, string]>
}

interface PinBytes {
  /** the keys sorted, back to back, one byte per character (a URL is ASCII) */
  keys: Uint8Array
  /** key i is keys[starts[i]] up to keys[starts[i + 1]] */
  starts: Uint32Array
  sizes: Float64Array
  /** key i's SHA-256 is the 64 hex digits from 64 i */
  shas: Uint8Array
  /** 1 when key i is in Essentials */
  essential: Uint8Array
  /** the first key with key i's SHA-256: a file kept once serves every key that has it */
  first: Uint32Array
  /** 1 at a first key whose file the folder holds */
  kept: Uint8Array
  /** the folder's files to delete at start (staleFiles) */
  stale: string[]
  pictures: string[]
  origins: string[]
}

const originOf = (key: string) => key.slice(0, key.indexOf('/', 'https://'.length))

/** a picture up to this size is its own thumbnail (tools/offline-thumbs.mjs makes none for it) */
const SMALL = 12 * 1024

/** Essentials is every file but the picture sites' large pictures; a drawing has no smaller copy. */
function essential(pictures: readonly string[], key: string, size: number): boolean {
  const origin = originOf(key)
  return (
    !pictures.includes(origin) ||
    key.startsWith('/thumb/', origin.length) ||
    key.endsWith('.svg') ||
    size <= SMALL
  )
}

// only files named by their content count: anything else in the folder is not ours to serve
// or delete
const KEPT_NAME = /^[0-9a-f]{64}$/

/** Kept files this list no longer pins (an earlier version's), and unfinished ones. */
export function staleFiles(list: OfflineList, names: readonly string[]): string[] {
  const pinned = new Set(Object.values(list.files).map(([, sha]) => sha))
  return names.filter(
    (name) => name.endsWith('.part') || (KEPT_NAME.test(name) && !pinned.has(name)),
  )
}

/** The list's arrays, with the kept and stale files among `names`, the offline folder's. */
export function pinBytes(list: OfflineList, names: readonly string[] = []): PinBytes {
  const keys = Object.keys(list.files).sort()
  const starts = new Uint32Array(keys.length + 1)
  const sizes = new Float64Array(keys.length)
  const essentials = new Uint8Array(keys.length)
  const first = new Uint32Array(keys.length)
  const kept = new Uint8Array(keys.length)
  const firstOf = new Map<string, number>()
  const origins = new Set<string>()
  const held = new Set(names)
  keys.forEach((key, i) => {
    const [size, sha] = list.files[key]!
    starts[i + 1] = starts[i]! + key.length
    sizes[i] = size
    essentials[i] = essential(list.pictures, key, size) ? 1 : 0
    if (!firstOf.has(sha)) firstOf.set(sha, i)
    first[i] = firstOf.get(sha)!
    if (first[i] === i && held.has(sha)) kept[i] = 1
    origins.add(originOf(key))
  })
  // copied out of Buffer's shared pool, whose memory cannot be transferred
  const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'))
  return {
    keys: bytes(keys.join('')),
    starts,
    sizes,
    shas: bytes(keys.map((key) => list.files[key]![1]).join('')),
    essential: essentials,
    first,
    kept,
    // a build without the list (no sites) must not take an earlier copy for stale
    stale: keys.length > 0 ? staleFiles(list, names) : [],
    pictures: list.pictures,
    origins: [...origins],
  }
}

/** What the worker thread runs: the list at `file`, matched against the folder `dir`. */
export function pinBytesOf(file: string, dir: string): PinBytes {
  let names: string[] = []
  try {
    names = readdirSync(dir)
  } catch {
    // no folder yet: nothing kept
  }
  return pinBytes(JSON.parse(readFileSync(file, 'utf8')) as OfflineList, names)
}

export const transferOf = (bytes: PinBytes) =>
  [bytes.keys, bytes.starts, bytes.sizes, bytes.shas, bytes.essential, bytes.first, bytes.kept].map(
    (array) => array.buffer as ArrayBuffer,
  )

const buffer = (array: Uint8Array) => Buffer.from(array.buffer, array.byteOffset, array.byteLength)

export class Pins {
  readonly count: number
  readonly origins: Set<string>
  /** the size of each tier, kept or not */
  readonly tierBytes = { essentials: 0, everything: 0 }
  // bytes, never decoded whole: a key or a SHA-256 becomes a string only when asked for
  private readonly keys: Buffer
  private readonly shas: Buffer

  constructor(readonly bytes: PinBytes) {
    this.count = bytes.sizes.length
    this.origins = new Set(bytes.origins)
    this.keys = buffer(bytes.keys)
    this.shas = buffer(bytes.shas)
    for (let i = 0; i < this.count; i++) {
      this.tierBytes.everything += bytes.sizes[i]!
      if (bytes.essential[i]) this.tierBytes.essentials += bytes.sizes[i]!
    }
  }

  get pictures(): readonly string[] {
    return this.bytes.pictures
  }

  key(i: number): string {
    return this.keys.toString('latin1', this.bytes.starts[i], this.bytes.starts[i + 1])
  }

  sha(i: number): string {
    return this.shas.toString('latin1', 64 * i, 64 * i + 64)
  }

  size(i: number): number {
    return this.bytes.sizes[i]!
  }

  essential(i: number): boolean {
    return this.bytes.essential[i] === 1
  }

  /** `key`'s index, or -1 */
  find(key: string): number {
    const wanted = Buffer.from(key, 'latin1')
    const { starts } = this.bytes
    let low = 0
    let high = this.count - 1
    while (low <= high) {
      const middle = (low + high) >>> 1
      const order = this.keys.compare(wanted, 0, wanted.length, starts[middle], starts[middle + 1])
      if (order === 0) return middle
      if (order < 0) low = middle + 1
      else high = middle - 1
    }
    return -1
  }
}

export const NO_PINS = new Pins(pinBytes({ version: 1, pictures: [], files: {} }))

/** The list at `file` and the kept files in `dir`, read by the worker thread `worker`. */
export function readPins(file: string, dir: string, worker: string): Promise<Pins> {
  return new Promise((resolve, reject) => {
    const thread = new Worker(worker, { workerData: { file, dir } })
    thread.once('message', (bytes: PinBytes) => resolve(new Pins(bytes)))
    thread.once('error', reject)
    thread.once('exit', () => reject(new Error('The offline list was not read.')))
  })
}
