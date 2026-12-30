// SPDX-License-Identifier: Apache-2.0
/**
 * The file loop every round-trip worker shares (tools/roundtrip/README.md):
 *
 *   RT_LIST      a file with one path per line: the files this worker runs
 *   RT_OUT       one JSON line per file is appended here
 *   RT_PROGRESS  each path is appended here before its file starts, so run.mjs can name
 *                the file a hang or a crash of the whole process stopped on
 *   RT_OP_MS     the time limit of one open or save (default 120 s)
 *   RT_RANDOM    how many random edit sequences each file gets (default 0), RT_SEED the first seed
 *   RT_KEEP      when set, a folder: a save with problems is written there to look at
 *                (`<path hash>-<file name>.<phase>.<ext>`; never inside the repository)
 */
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { CorpusTimeout, stackTop, withTimeout } from '../../corpus/corpus.mjs'

const OP_MS = Number(process.env.RT_OP_MS ?? 120_000)

/** the seeds of the random edit sequences each file gets */
export const randomRuns = Array.from(
  { length: Number(process.env.RT_RANDOM ?? 0) },
  (_, i) => Number(process.env.RT_SEED ?? 1) + i,
)

/** Writes a save with problems to RT_KEEP, when set. */
export function keepSaved(file, phase, bytes, problems) {
  if (!process.env.RT_KEEP || !problems.length || !bytes) return
  mkdirSync(process.env.RT_KEEP, { recursive: true })
  const name = basename(file)
  const ext = name.slice(name.lastIndexOf('.'))
  const hash = createHash('sha256').update(file).digest('hex').slice(0, 8)
  writeFileSync(join(process.env.RT_KEEP, `${hash}-${name}.${phase}${ext}`), bytes)
}

const OLE = [0xd0, 0xcf, 0x11, 0xe0]
const ENCRYPTION_INFO = Buffer.from('EncryptionInfo', 'utf16le')

/** An encrypted Office package: an OLE compound file with an EncryptionInfo stream. */
export function passwordProtected(bytes) {
  return OLE.every((b, i) => bytes[i] === b) && Buffer.from(bytes).includes(ENCRYPTION_INFO)
}

/** A time limit hit: RT_OP_MS, or the workbook engine client's own (XlsxWorkerClient). */
export function timeoutOf(error) {
  if (error instanceof CorpusTimeout) return error
  const message = String(error?.message ?? '')
  return message.startsWith('Spreadsheet worker timed out;') ? new CorpusTimeout(message) : null
}

/** One open or save, bounded by RT_OP_MS. */
export function timed(promise) {
  return withTimeout(Promise.resolve(promise), OP_MS)
}

export async function runList(format, roundTrip) {
  const files = readFileSync(process.env.RT_LIST, 'utf8').split('\n').filter(Boolean)
  for (const file of files) {
    if (process.env.RT_PROGRESS) appendFileSync(process.env.RT_PROGRESS, `${file}\n`)
    const start = performance.now()
    let record
    try {
      record = await roundTrip(file)
    } catch (error) {
      record = timeoutOf(error)
        ? { status: 'timeout', error: error.message }
        : {
            status: 'crash',
            error: String(error?.message ?? error).slice(0, 500),
            at: stackTop(error),
          }
    }
    const ms = Math.round(performance.now() - start)
    appendFileSync(process.env.RT_OUT, `${JSON.stringify({ file, format, ms, ...record })}\n`)
    // let the event loop settle and collect between files
    globalThis.gc?.()
  }
}
