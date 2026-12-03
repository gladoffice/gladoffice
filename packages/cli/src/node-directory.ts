// SPDX-License-Identifier: Apache-2.0
/**
 * A folder on disk as the platform's package code reads and writes one (`PackageDirectory`),
 * so the CLI shares its audio project folders (what GladOffice owns, docs/format/gladaudio.md,
 * The package) and its check before every write. Each write, removal and folder made below
 * the package folder is checked for a link right before it happens.
 */
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { PackageDirectory } from '@gladoffice/platform/package-folder'
import { CliError, EXIT } from './result'

/**
 * Refuse a path below `root` whose folders (or the entry itself) include a link: the write
 * would land outside the package folder, and outside the allowed roots.
 */
export function assertNoLink(root: string, name: string): void {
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
      const entries: { name: string; kind: 'file' | 'directory'; size?: number }[] = []
      for (const entry of readdirSync(here, { withFileTypes: true })) {
        // links are never followed
        if (entry.isDirectory()) entries.push({ name: entry.name, kind: 'directory' })
        else if (entry.isFile())
          entries.push({
            name: entry.name,
            kind: 'file',
            size: lstatSync(join(here, entry.name)).size,
          })
      }
      return entries
    },
    async read(name, max) {
      const abs = join(here, name)
      const stat = lstatSync(abs)
      if (!stat.isFile()) throw new Error(`${rel(name)} is not a file`)
      if (max !== undefined && stat.size > max)
        throw new Error(`${rel(name)} is larger than the ${max} bytes a document may hold`)
      const buf = readFileSync(abs)
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    },
    async write(name, bytes) {
      if (!write) throw new Error(`${root} is open to read only`)
      assertNoLink(root, rel(name))
      write(join(here, name), bytes)
    },
    async remove(name) {
      assertNoLink(root, rel(name))
      rmSync(join(here, name), { force: true, recursive: true })
    },
    async directory(name, create = false) {
      assertNoLink(root, rel(name))
      if (create) mkdirSync(join(here, name), { recursive: true })
      else if (!lstatSync(join(here, name)).isDirectory()) throw new Error(`no folder ${rel(name)}`)
      return nodeDirectory(root, write, rel(name))
    },
  }
}
