// SPDX-License-Identifier: Apache-2.0
// The raw, gzip and Brotli sizes gladoffice-build.json records (docs/spec/architecture.md,
// Compressed sizes): measured in worker threads, nothing written.
import { availableParallelism } from 'node:os'
import { statSync } from 'node:fs'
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
  /** the Brotli size of the file as served, hashes and all: what a transfer-time model needs */
  brotliServed: number
}

/** the content hashes in the names of Vite's output files: every file under `assets/` in `paths`, relative to the output folder */
export const chunkHashes = (paths: readonly string[]): string[] =>
  paths.flatMap((path) => /^assets[\\/].*-([A-Za-z0-9_-]{8})\.\w+$/.exec(path)?.[1] ?? [])

// Identical source gets new chunk hashes in every build, and the hash bytes alone swung a
// chunk's Brotli size by about ±60 B, so `gzip` and `brotli` are measured with each emitted
// hash replaced by one placeholder: the size budgets then move with code only.
// CommonJS, run with `eval`: the config is bundled, so a worker file beside it has no path.
const workerSource = `
const { parentPort, workerData } = require('node:worker_threads')
const { readFileSync } = require('node:fs')
const { brotliCompressSync, gzipSync, constants } = require('node:zlib')
const hashes = new Set(workerData)
const brotli = (bytes) =>
  brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length
parentPort.on('message', (file) => {
  try {
    const bytes = readFileSync(file)
    const text = bytes.toString('latin1')
    const normal = /\\.(?:js|css|html|json|svg)$/.test(file)
      ? text.replace(/-([A-Za-z0-9_-]{8})(?=\\.\\w)/g, (name, hash) => (hashes.has(hash) ? '-xxxxxxxx' : name))
      : text
    const measured = normal === text ? bytes : Buffer.from(normal, 'latin1')
    const size = brotli(measured)
    parentPort.postMessage({
      raw: bytes.length,
      gzip: gzipSync(measured, { level: 9 }).length,
      brotli: size,
      brotliServed: measured === bytes ? size : brotli(bytes),
    })
  } catch (error) {
    parentPort.postMessage({ error: String((error && error.stack) || error) })
  }
})
`

/**
 * each file's sizes, in the files' order, measured by `jobs` worker threads, largest first;
 * `hashes` are the content hashes to normalise (`chunkHashes` of every output file)
 */
export async function compressedSizes(
  files: readonly string[],
  jobs = sizeJobs(),
  hashes: readonly string[] = [],
): Promise<CompressedSize[]> {
  const order = files
    .map((file, index) => ({ index, bytes: statSync(file, { throwIfNoEntry: false })?.size ?? 0 }))
    .sort((a, b) => b.bytes - a.bytes || a.index - b.index)
  const idle = Array.from(
    { length: Math.min(jobs, files.length) },
    () => new Worker(workerSource, { eval: true, workerData: [...hashes] }),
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
      const { raw, gzip, brotli, brotliServed } = sizes
      results[index] = { file, raw, gzip, brotli, brotliServed }
    })
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()))
  }
  return results
}
