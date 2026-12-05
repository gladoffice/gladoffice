// SPDX-License-Identifier: Apache-2.0
/**
 * A `.gladmusic` package (reserved for Beta; docs/format/gladmusic.md, Sampled instruments):
 * a ZIP of `score.gladmusic` and a `samples/` folder. This version reads the score alone and
 * says so (`packaged`); the editor opens it read-only. Its own module, so the unzipper loads
 * only when a package is opened (format-ops.md, Kept instrument sounds). The ZIP is read by
 * the shared bounded reader (`@gladoffice/platform/unzip-capped`).
 */
import { inflateWithin, zipDirectory } from '@gladoffice/platform/unzip-capped'
import { readMusicFile } from './file'
import { MusicFileError } from './file-text'
// a package's tracks keep sampler voices: the check of kept voices comes with its reader
import './synth/voice-check'

const SCORE = 'score.gladmusic'
const MAX_SCORE = 64 * 1024 * 1024
/** a package's directory: one score and its samples */
const DIRECTORY = { entries: 65_535, bytes: 16 * 1024 * 1024 }

const fail = (message: string): never => {
  throw new MusicFileError(message, '')
}
const reason = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(/^zip rejected: /, '')

/**
 * The one `score.gladmusic` entry's bytes (at most 64 MiB): stored as is, or inflated within
 * the size it declares; nothing else is opened, the samples included.
 */
function scoreBytes(bytes: Uint8Array): Uint8Array {
  let entries: ReturnType<typeof zipDirectory>
  try {
    entries = zipDirectory(bytes, DIRECTORY)
  } catch (error) {
    return fail(`not a readable .gladmusic package (${reason(error)})`)
  }
  const scores = entries.filter((entry) => entry.name === SCORE)
  if (!scores.length) return fail(`not a .gladmusic package: it has no ${SCORE}`)
  if (scores.length > 1) fail(`a .gladmusic package holds one ${SCORE}`)
  const entry = scores[0]!
  const data = entry.data()
  if (entry.size > MAX_SCORE || data.length > MAX_SCORE)
    fail(`${SCORE} is larger than ${MAX_SCORE / 2 ** 20} MiB`)
  if (entry.method === 0) {
    if (data.length !== entry.size) fail(`${SCORE} does not hold the size it declares`)
    return data
  }
  if (entry.method !== 8) fail(`${SCORE} uses a compression this version does not read`)
  try {
    return inflateWithin(data, entry.size, SCORE)
  } catch (error) {
    return fail(reason(error))
  }
}

/** The package's score through the strict gate (`scoreBytes`, then `readMusicFile`). */
export function readMusicPackage(bytes: Uint8Array): ReturnType<typeof readMusicFile> & {
  packaged: true
} {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(scoreBytes(bytes))
  return { ...readMusicFile(text), packaged: true }
}
