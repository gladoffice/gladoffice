// SPDX-License-Identifier: Apache-2.0
// The raw, gzip and Brotli sizes gladoffice-build.json records (docs/spec/architecture.md,
// Compressed sizes): measured in worker threads, nothing written.
import { availableParallelism } from 'node:os'
import { readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'

/** the files whose compressed sizes the build records */
export const sizedFile = (file: string): boolean => /\.(?:js|css|wasm|html|json|svg)$/.test(file)

/** how many files are compressed at once: GLADOFFICE_SIZE_JOBS, or half the cores */
export function sizeJobs(
  env: Record<string, string | undefined> = process.env,
  cores = availableParallelism(),
): number {
  const jobs = Number(env.GLADOFFICE_SIZE_JOBS)
  return Number.isInteger(jobs) && jobs > 0 ? jobs : Math.max(1, Math.floor(cores / 2))
}

/** each item's result, in the items' order, with at most `limit` runs at once */
export async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  let failed = false
  const lane = async () => {
    while (!failed && next < items.length) {
      const index = next++
      try {
        results[index] = await run(items[index], index)
      } catch (error) {
        failed = true
        throw error
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane))
  return results
}

interface CompressedSize {
  file: string
  raw: number
  gzip: number
  brotli: number
}

// a hash where a file names another: `-` and 8 characters before the extension
const HASH_REFERENCE = String.raw`-([A-Za-z0-9_-]{8})(?=\.\w)`

// About 3 in 4 of Rollup's hashes start with B, C or D (build 36: 2,641 of 3,498 names; the
// rest start with any character), and stand-ins follow that: uniform first characters
// measured build 36's editor-preload.json 2.3% over its served size.
function standIn(key: string): string {
  const digest = createHash('sha256').update(key).digest()
  const text = digest.toString('base64url')
  const top = digest[0] >> 6
  return top ? 'ABCD'[top] + text.slice(1, 8) : text.slice(1, 9)
}

/**
 * each content hash in the names of Vite's output files (every file under `assets/` in
 * `paths`, relative to `folder`) and its stand-in for the measurement
 */
export function hashStandIns(folder: string, paths: readonly string[]): Map<string, string> {
  const named = paths.flatMap((path) => {
    const match = /^(assets[\\/].*-)([A-Za-z0-9_-]{8})(\.\w+)$/.exec(path)
    return match
      ? [{ path, hash: match[2], name: (match[1] + match[3]).replaceAll('\\', '/') }]
      : []
  })
  const seen = new Set<string>()
  const shared = new Set<string>()
  for (const { name } of named) (seen.has(name) ? shared : seen).add(name)
  const contents = new Map(
    named
      .filter(({ name }) => shared.has(name))
      .map(({ path }) => [path, readFileSync(join(folder, path)).toString('latin1')]),
  )
  const sha = (text: string) => createHash('sha256').update(text).digest('base64url')
  // Files that share a name are told apart by their content with the hashes replaced: first
  // by one placeholder, then by the previous round's stand-ins, so two `index-` wrappers of
  // different chunks part too, until a round tells no more files apart. Files still equal
  // share a stand-in between rounds, so no order-dependent number parts them early.
  let standIns = new Map(named.map(({ hash }) => [hash, 'xxxxxxxx']))
  let distinct = 0
  for (let round = 0; ; round++) {
    const keys = named.map(({ path, hash, name }) => {
      if (!shared.has(name)) return { hash, key: name }
      const content = contents
        .get(path)!
        .replace(new RegExp(HASH_REFERENCE, 'g'), (ref, h) =>
          standIns.has(h) ? `-${standIns.get(h)}` : ref,
        )
      return { hash, key: `${name} ${sha(content)}` }
    })
    keys.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    const count = new Set(keys.map(({ key }) => key)).size
    if (count > distinct && round < 8) {
      standIns = new Map(
        keys.map(({ hash, key }): [string, string] => [hash, standIn(key)]).reverse(),
      )
      distinct = count
      continue
    }
    const numbered = new Map<string, string>()
    let previous = ''
    let same = 0
    for (const { hash, key } of keys) {
      // the equal keys left are interchangeable files: numbered so each keeps its own stand-in
      same = key === previous ? same + 1 : 0
      previous = key
      if (!numbered.has(hash)) numbered.set(hash, standIn(`${key} ${same}`))
    }
    return numbered
  }
}

// Identical source gets new chunk hashes in every build, and the hash bytes alone swung a
// chunk's Brotli size by about ±60 B, so `gzip` and `brotli` are measured with each emitted
// hash replaced by its stand-in, which stays the same while the code does. One placeholder
// for all of them compressed too well: build 36's editor-preload.json, 834 names, measured
// 5,648 B against 11,104 B served.
// CommonJS, run with `eval`: the config is bundled, so a worker file beside it has no path.
const workerSource = `
const { parentPort, workerData } = require('node:worker_threads')
const { readFileSync } = require('node:fs')
const { brotliCompressSync, gzipSync, constants } = require('node:zlib')
const standIns = workerData
const brotli = (bytes) =>
  brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length
parentPort.on('message', (file) => {
  try {
    const bytes = readFileSync(file)
    const text = bytes.toString('latin1')
    const normal = /\\.(?:js|css|html|json|svg)$/.test(file)
      ? text.replace(new RegExp(${JSON.stringify(HASH_REFERENCE)}, 'g'), (ref, hash) =>
          standIns.has(hash) ? '-' + standIns.get(hash) : ref)
      : text
    const measured = normal === text ? bytes : Buffer.from(normal, 'latin1')
    parentPort.postMessage({
      raw: bytes.length,
      gzip: gzipSync(measured, { level: 9 }).length,
      brotli: brotli(measured),
    })
  } catch (error) {
    parentPort.postMessage({ error: String((error && error.stack) || error) })
  }
})
`

/**
 * each file's sizes, in the files' order, measured by `jobs` worker threads, largest first;
 * `standIns` replace the content hashes (`hashStandIns` of every output file)
 */
export async function compressedSizes(
  files: readonly string[],
  jobs = sizeJobs(),
  standIns: ReadonlyMap<string, string> = new Map(),
): Promise<CompressedSize[]> {
  const order = files
    .map((file, index) => ({ index, bytes: statSync(file, { throwIfNoEntry: false })?.size ?? 0 }))
    .sort((a, b) => b.bytes - a.bytes || a.index - b.index)
  const idle = Array.from(
    { length: Math.min(jobs, files.length) },
    () => new Worker(workerSource, { eval: true, workerData: standIns }),
  )
  const workers = [...idle]
  const results = new Array<CompressedSize>(files.length)
  try {
    await mapLimited(order, workers.length, async ({ index }) => {
      const worker = idle.pop()!
      const file = files[index]
      const sizes = await new Promise<Omit<CompressedSize, 'file'>>((done, fail) => {
        const settle = (message: Omit<CompressedSize, 'file'> & { error?: string }) => {
          worker.off('error', fail)
          if (message.error) fail(new Error(`${file}: ${message.error}`))
          else done(message)
        }
        worker.once('message', settle)
        worker.once('error', fail)
        worker.postMessage(file)
      })
      idle.push(worker)
      const { raw, gzip, brotli } = sizes
      results[index] = { file, raw, gzip, brotli }
    })
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()))
  }
  return results
}
