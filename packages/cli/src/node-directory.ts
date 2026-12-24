// SPDX-License-Identifier: Apache-2.0
/**
 * A folder on disk as the platform's package code reads and writes one (`PackageDirectory`),
 * so the CLI shares its audio project folders (what GladOffice owns, docs/format/gladaudio.md,
 * The package) and its check before every write. Each write, removal and folder made below
 * the package folder is checked for a link right before it happens.
 */
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  rmdirSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import type { PackageDirectory } from '@gladoffice/platform/package-folder'
import { noteRead } from './read-files'
import { CliError, EXIT } from './result'

/**
 * Refuse a path below `root` whose folders (or the entry itself) include a link: the write
 * would land outside the package folder, and outside the allowed roots.
 */
function assertNoLink(root: string, name: string): void {
  const parts = name.split('/')
  for (let at = 1; at <= parts.length; at++) {
    let link: boolean
    try {
      link = lstatSync(join(root, ...parts.slice(0, at))).isSymbolicLink()
    } catch {
      return // not there yet: nothing below it is either
    }
    if (link)
      throw new CliError(
        EXIT.file,
        `${parts.slice(0, at).join('/')} in ${root} is a link: a package folder is written only into its own folders`,
        undefined,
        { reason: 'output_exists', suggestion: 'remove the link, or write into a new folder' },
      )
  }
}

/**
 * A regular file's bytes, read through one handle opened without waiting (a FIFO or a device
 * put there after a look is refused, not waited on) and without following a link, judged by
 * that handle: at most `max` bytes, never more than the file held when it was opened.
 */
function readRegularFile(path: string, max = Number.MAX_SAFE_INTEGER): Uint8Array {
  // O_NONBLOCK and O_NOFOLLOW are POSIX's; Windows has no FIFO to wait on
  const fd = openSync(
    path,
    constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0),
  )
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile()) throw new Error(`${path} is not a file`)
    if (stat.size > max) throw new Error(`${path} is larger than the ${max} bytes it may hold`)
    const out = new Uint8Array(stat.size)
    let at = 0
    while (at < out.length) {
      const read = readSync(fd, out, at, Math.min(out.length - at, 1 << 30), at)
      if (read === 0) break
      at += read
    }
    return at === out.length ? out : out.subarray(0, at)
  } finally {
    closeSync(fd)
  }
}

/**
 * The folder `root`/`prefix` as a package directory; `write` writes a file atomically
 * (fs.ts's `writeOutput`), absent for a folder only read.
 */
export function nodeDirectory(
  root: string,
  write?: (abs: string, bytes: Uint8Array) => void,
  prefix = '',
): PackageDirectory {
  const here = prefix ? join(root, ...prefix.split('/')) : root
  const rel = (name: string) => (prefix ? `${prefix}/${name}` : name)
  return {
    name: here.split(/[\\/]/).pop() ?? here,
    async list() {
      const entries: { name: string; kind: 'file' | 'directory' | 'other'; size?: number }[] = []
      for (const entry of readdirSync(here, { withFileTypes: true })) {
        // links are never followed: listed as `other`, never read, written or removed
        if (entry.isDirectory()) entries.push({ name: entry.name, kind: 'directory' })
        else if (entry.isFile())
          entries.push({
            name: entry.name,
            kind: 'file',
            size: lstatSync(join(here, entry.name)).size,
          })
        else entries.push({ name: entry.name, kind: 'other' })
      }
      return entries
    },
    async read(name, max) {
      const abs = join(here, name)
      const stat = lstatSync(abs)
      if (!stat.isFile()) throw new Error(`${rel(name)} is not a file`)
      if (max !== undefined && stat.size > max)
        throw new Error(`${rel(name)} is larger than the ${max} bytes a document may hold`)
      // the look above names the file; the handle decides what is read
      try {
        const bytes = readRegularFile(abs, max)
        noteRead(abs, bytes)
        return bytes
      } catch (error) {
        throw new Error(`${rel(name)}: ${(error as Error).message.replace(abs, 'it')}`, {
          cause: error,
        })
      }
    },
    async write(name, bytes) {
      if (!write) throw new Error(`${root} is open to read only`)
      assertNoLink(root, rel(name))
      write(join(here, name), bytes)
    },
    async remove(name, kind) {
      assertNoLink(root, rel(name))
      // looked at again: removed only while it is still of `kind` (a regular file, or an
      // empty folder), never recursive; anything else, or nothing there, is left
      const stat = lstatSync(join(here, name), { throwIfNoEntry: false })
      if (!stat) return
      if (kind === 'directory') {
        if (!stat.isDirectory()) return
        try {
          rmdirSync(join(here, name))
        } catch (error) {
          if ((error as { code?: unknown }).code !== 'ENOTEMPTY') throw error
        }
        return
      }
      if (stat.isFile()) rmSync(join(here, name), { force: true })
    },
    async directory(name, create = false) {
      assertNoLink(root, rel(name))
      if (create) mkdirSync(join(here, name), { recursive: true })
      else if (!lstatSync(join(here, name)).isDirectory()) throw new Error(`no folder ${rel(name)}`)
      return nodeDirectory(root, write, rel(name))
    },
  }
}
