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
export const STORED_EXTENSIONS: ReadonlySet<string> = new Set([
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

/** The ZIP form of a format's entries: `mimetype` first and stored, the rest sorted by name. */
export function packForm(files: Entries, mimetype: string): Uint8Array {
  const stored = (name: string) =>
    name === 'mimetype' ||
    (name.startsWith('media/') && STORED_EXTENSIONS.has(name.slice(name.lastIndexOf('.') + 1)))
  const rest = [...files]
    .filter(([n]) => n !== 'mimetype')
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return writeZip([['mimetype', enc(mimetype)], ...rest], stored)
}
