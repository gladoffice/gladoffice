// SPDX-License-Identifier: Apache-2.0
// ZIP for the git-friendly formats: read capped (zip-gate's limits, for untrusted input), write
// deterministic (fixed dates, given order), and the ZIP form of a format (a stored `mimetype`
// first, the other entries sorted by name, compressed media stored).
import { zipSync, type Zippable } from 'fflate'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import { DEFAULT_ZIP_LIMITS } from '@gladoffice/zip-gate'
import { enc } from './text'

export type Entries = Map<string, Uint8Array>

/** Read a ZIP from an untrusted source: entry count and sizes capped (zip-gate's limits). */
export function readZip(bytes: Uint8Array, fail: (message: string) => Error): Entries {
  let raw: Record<string, Uint8Array>
  try {
    raw = unzipCapped(bytes, {
      entry: DEFAULT_ZIP_LIMITS.maxPartBytes,
      total: DEFAULT_ZIP_LIMITS.maxTotalBytes,
      count: DEFAULT_ZIP_LIMITS.maxParts,
    })
  } catch (error) {
    throw fail(`not a readable ZIP (${(error as Error).message})`)
  }
  const out: Entries = new Map()
  for (const [name, data] of Object.entries(raw)) if (!name.endsWith('/')) out.set(name, data)
  return out
}

/** every entry's date: fixed, so the same content gives the same bytes */
const MTIME = new Date(1980, 0, 1)

/** A ZIP of `entries` in the given order; `stored` names are not compressed. */
export function writeZip(
  entries: [string, Uint8Array][],
  stored: (name: string) => boolean,
): Uint8Array {
  const files: Zippable = {}
  for (const [name, data] of entries) files[name] = [data, { level: stored(name) ? 0 : 6 }]
  return zipSync(files, { mtime: MTIME })
}

/** media formats that are compressed already: stored, not deflated, in the ZIP form */
const STORED_EXTENSIONS: ReadonlySet<string> = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'mp3',
  'm4a',
  'mp4',
  'webm',
  'mov',
  'ogg',
  'opus',
  'flac',
  'docx',
  'xlsx',
  'pptx',
  'zip',
  'glb',
])

/**
 * The ZIP form of a format's entries: `mimetype` first and stored, the rest sorted by name.
 * Entries that `readZip` would refuse (zip-gate's count and sizes) are refused here, through
 * `fail`, so that a save never replaces a file with one that does not reopen.
 */
export function packForm(
  files: Entries,
  mimetype: string,
  fail: (message: string) => Error,
): Uint8Array {
  const { maxParts, maxPartBytes, maxTotalBytes } = DEFAULT_ZIP_LIMITS
  const count = files.size + (files.has('mimetype') ? 0 : 1)
  if (count > maxParts)
    throw fail(`${count} entries; a reader opens at most ${maxParts}, so it is not written`)
  // the mimetype entry the ZIP gets, whatever `files` holds under that name
  let total = enc(mimetype).length - (files.get('mimetype')?.length ?? 0)
  for (const [name, data] of files) {
    if (data.length > maxPartBytes)
      throw fail(`${name} is ${data.length} bytes; a reader opens at most ${maxPartBytes} an entry`)
    total += data.length
  }
  if (total > maxTotalBytes)
    throw fail(`${total} bytes in all; a reader opens at most ${maxTotalBytes}`)
  const stored = (name: string) =>
    name === 'mimetype' ||
    (name.startsWith('media/') && STORED_EXTENSIONS.has(name.slice(name.lastIndexOf('.') + 1)))
  const rest = [...files]
    .filter(([n]) => n !== 'mimetype')
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return writeZip([['mimetype', enc(mimetype)], ...rest], stored)
}
