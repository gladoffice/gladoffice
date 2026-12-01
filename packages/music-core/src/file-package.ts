// SPDX-License-Identifier: Apache-2.0
/**
 * A `.gladmusic` package (reserved for Beta; docs/format/gladmusic.md, Sampled instruments):
 * a ZIP of `score.gladmusic` and a `samples/` folder. This version reads the score alone and
 * says so (`packaged`); the editor opens it read-only. Its own module, so the unzipper loads
 * only when a package is opened (format-ops.md, Kept instrument sounds).
 */
import { Inflate } from 'fflate'
import { readMusicFile } from './file'
import { MusicFileError } from './file-text'
// a package's tracks keep sampler voices: the check of kept voices comes with its reader
import './synth/voice-check'

const SCORE = 'score.gladmusic'
const MAX_SCORE = 64 * 1024 * 1024
/** compressed bytes inflated at a time, so a lying entry stops within one slice */
const SLICE = 64 * 1024

const fail = (message: string): never => {
  throw new MusicFileError(message, '')
}

/** The one `score.gladmusic` entry of the central directory: where its data is and how big. */
function scoreEntry(bytes: Uint8Array): { method: number; at: number; size: number; raw: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0 || bytes.length - end > 22 + 0xffff) fail('not a readable .gladmusic package')
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const name = new TextEncoder().encode(SCORE)
  let found: { method: number; at: number; size: number; raw: number } | undefined
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50)
      fail('not a readable .gladmusic package')
    const nameLength = view.getUint16(at + 28, true)
    const next =
      at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    const entry = bytes.subarray(at + 46, at + 46 + nameLength)
    if (entry.length === name.length && entry.every((b, k) => b === name[k])) {
      if (found) fail(`a .gladmusic package holds one ${SCORE}`)
      const size = view.getUint32(at + 20, true)
      const raw = view.getUint32(at + 24, true)
      if (size === 0xffffffff || raw === 0xffffffff) fail(`${SCORE} is too large`)
      const local = view.getUint32(at + 42, true)
      if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50)
        fail('not a readable .gladmusic package')
      const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      found = { method: view.getUint16(at + 10, true), at: data, size, raw }
    }
    at = next
  }
  if (!found) return fail(`not a .gladmusic package: it has no ${SCORE}`)
  if (found.raw > MAX_SCORE || found.size > MAX_SCORE)
    fail(`${SCORE} is larger than ${MAX_SCORE / 2 ** 20} MiB`)
  if (found.at + found.size > bytes.length) fail('not a readable .gladmusic package')
  return found
}

/** The entry's bytes: stored as is, or inflated slice by slice, never past its declared size. */
function scoreBytes(bytes: Uint8Array): Uint8Array {
  const entry = scoreEntry(bytes)
  const data = bytes.subarray(entry.at, entry.at + entry.size)
  if (entry.method === 0) return data
  if (entry.method !== 8) fail(`${SCORE} uses a compression this version does not read`)
  const out = new Uint8Array(entry.raw)
  let length = 0
  const inflate = new Inflate((chunk) => {
    if (length + chunk.length > entry.raw) fail(`${SCORE} inflates past its declared size`)
    out.set(chunk, length)
    length += chunk.length
  })
  try {
    for (let i = 0; i < data.length; i += SLICE)
      inflate.push(data.subarray(i, i + SLICE), i + SLICE >= data.length)
  } catch (error) {
    if (error instanceof MusicFileError) throw error
    fail(`not a readable .gladmusic package (${(error as Error).message})`)
  }
  if (length !== entry.raw) fail(`${SCORE} is shorter than its declared size`)
  return out
}

/**
 * The package's score through the strict gate: its one `score.gladmusic` entry (at most
 * 64 MiB), found in the central directory; nothing else is opened, the samples included.
 */
export function readMusicPackage(bytes: Uint8Array): ReturnType<typeof readMusicFile> & {
  packaged: true
} {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(scoreBytes(bytes))
  return { ...readMusicFile(text), packaged: true }
}
