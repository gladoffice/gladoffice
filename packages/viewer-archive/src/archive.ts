// SPDX-License-Identifier: Apache-2.0
/**
 * An archive as a list of entries (docs/spec/viewers.md, Archive): each format's reader
 * loads only when a file of that format opens. DOM-free.
 */

import { wallTime } from '@gladoffice/platform/wall-time'

export interface Entry {
  /** the path inside the archive, `/`-separated, as the archive names it */
  path: string
  dir: boolean
  /** unpacked bytes */
  size: number
  /** bytes in the archive, where the format knows them per entry */
  packed?: number
  modified?: Date
  /** `modified` is the clock of the computer that made the archive, in no known zone (ZIP) */
  wallClock?: true
  /** over the zip-bomb limits: listed, never unpacked */
  blocked?: boolean
  /** the entry's bytes (files only) */
  read(): Promise<Uint8Array>
}

/** when the entry was modified, for a program: a ZIP's own clock time says no `Z` */
export const modifiedText = ({ modified, wallClock }: Entry): string | undefined =>
  wallClock ? modified && wallTime(modified) : modified?.toISOString()

export type ArchiveFormat = 'zip' | 'tar' | 'gz' | '7z'

export interface Archive {
  format: ArchiveFormat
  entries: Entry[]
}

/** why an archive or entry cannot be read; the viewer says it in the UI language */
export type Reason = 'encrypted' | 'rar' | 'unknown' | 'corrupt' | 'method' | 'tooLarge'

export class ArchiveError extends Error {
  constructor(readonly reason: Reason) {
    super(`archive: ${reason}`)
  }
}

/** one entry may unpack to at most 500 MB, all of them to at most 2 GB (zip-bomb guard) */
export const ENTRY_LIMIT = 500 * 1024 ** 2
export const TOTAL_LIMIT = 2 * 1024 ** 3

/**
 * Marks the entries that may not be unpacked: one over the entry limit, and every entry
 * that would take the total, in archive order, past the total limit.
 */
export function applyLimits(entries: Entry[], entryLimit = ENTRY_LIMIT, totalLimit = TOTAL_LIMIT) {
  let total = 0
  for (const entry of entries) {
    if (entry.dir) continue
    if (entry.blocked || entry.size > entryLimit || total + entry.size > totalLimit) {
      entry.blocked = true
      continue
    }
    total += entry.size
  }
  return entries
}

/** a path's parts that are safe as folder and file names: never absolute, never `..` */
export function safePath(path: string): string[] {
  return path
    .split(/[/\\]+/)
    .map((part) =>
      part
        .replace(/^[a-zA-Z]:$/, '')
        // eslint-disable-next-line no-control-regex -- control characters are what it removes
        .replace(/[\u0000-\u001f<>:"|?*]/g, '_')
        .replace(/[. ]+$/, ''),
    )
    .filter((part) => part !== '' && part !== '.' && part !== '..')
}

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length))

function isTar(bytes: Uint8Array) {
  return bytes.length >= 512 && ascii(bytes, 257, 5) === 'ustar'
}

/** the archive in `bytes`, its format told by its first bytes (and `.tar` by its name) */
export async function readArchive(name: string, bytes: Uint8Array): Promise<Archive> {
  const head = ascii(bytes, 0, 6)
  let archive: Archive
  if (head.startsWith('PK\x03\x04') || head.startsWith('PK\x05\x06')) {
    archive = { format: 'zip', entries: await (await import('./zip')).readZip(bytes) }
  } else if (head === '7z\xbc\xaf\x27\x1c') {
    archive = { format: '7z', entries: (await import('./sevenzip')).read7z(bytes) }
  } else if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    archive = await (await import('./gzip')).readGzip(name, bytes)
  } else if (head.startsWith('Rar!')) {
    throw new ArchiveError('rar')
  } else if (isTar(bytes) || /\.tar$/i.test(name)) {
    archive = { format: 'tar', entries: (await import('./tar')).readTar(bytes) }
  } else throw new ArchiveError('unknown')
  applyLimits(archive.entries)
  return archive
}

export { isTar }
