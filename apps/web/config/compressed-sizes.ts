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
}

// Rollup's 8-character content hash in a file name another file refers to. Identical source
// gets different hashes from build to build, and the hash bytes alone swung a chunk's Brotli
// size by about ±60 B, so gzip and Brotli are measured with every hash replaced by one
// placeholder: the budgets then move with code only. `raw` stays the file's real length.
const hashedName = String.raw`-[A-Za-z0-9_-]{8}(?=\.(?:js|css|wasm|json|svg|woff2|webp|png)\b)`

// CommonJS, run with `eval`: the config is bundled, so a worker file beside it has no path.
const workerSource = `
const { parentPort } = require('node:worker_threads')
const { readFileSync } = require('node:fs')
const { brotliCompressSync, gzipSync, constants } = require('node:zlib')
const hashedName = new RegExp(${JSON.stringify(hashedName)}, 'g')
parentPort.on('message', (file) => {
  try {
    const bytes = readFileSync(file)
    const measured = /\\.(?:js|css|html|json|svg)$/.test(file)
      ? Buffer.from(bytes.toString('latin1').replace(hashedName, '-xxxxxxxx'), 'latin1')
      : bytes
    parentPort.postMessage({
      raw: bytes.length,
      gzip: gzipSync(measured, { level: 9 }).length,
      brotli: brotliCompressSync(measured, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
    })
  } catch (error) {
    parentPort.postMessage({ error: String((error && error.stack) || error) })
  }
})
`

/** each file's sizes, in the files' order, measured by `jobs` worker threads, largest first */
export async function compressedSizes(
  files: readonly string[],
  jobs = sizeJobs(),
): Promise<CompressedSize[]> {
  const order = files
    .map((file, index) => ({ index, bytes: statSync(file, { throwIfNoEntry: false })?.size ?? 0 }))
    .sort((a, b) => b.bytes - a.bytes || a.index - b.index)
  const idle = Array.from(
    { length: Math.min(jobs, files.length) },
    () => new Worker(workerSource, { eval: true }),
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
      results[index] = { file, raw: sizes.raw, gzip: sizes.gzip, brotli: sizes.brotli }
    })
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()))
  }
  return results
}
