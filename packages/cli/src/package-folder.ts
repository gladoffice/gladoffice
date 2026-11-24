// SPDX-License-Identifier: Apache-2.0
/**
 * The unpacked folder form of a package (docs/spec/gladdoc.md, Conventions shared with
 * `.glad`): the folder holds exactly the entries of the ZIP. Reading gives the entries;
 * writing writes only changed files and removes entries the new package no longer has,
 * never a dot-file or dot-folder (`.git`, an editor's own files).
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
} from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { assertNotOpen } from './open-files'
import { realizedPath, writeOutput } from './fs'
import { CliError, EXIT } from './result'

/** A package's entries by their `/`-separated path. */
export type PackageEntries = Map<string, Uint8Array>

/** At most this many entries in a folder read, the Office packages' part ceiling. */
const MAX_ENTRIES = 10_000

const hidden = (name: string) => name.startsWith('.')

/** A safe relative entry path: no empty, dot, `..` or absolute segment. */
function assertEntryPath(name: string): void {
  const parts = name.split('/')
  if (!name || name.includes('\\') || parts.some((p) => !p || p === '.' || p === '..' || hidden(p)))
    throw new CliError(EXIT.conversion, `unsafe package entry name: ${name}`, undefined, {
      reason: 'invalid_file',
    })
}

/** Every regular file under `dir` (dot-entries and links left out), by its relative path. */
function walk(dir: string, prefix: string, found: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (hidden(entry.name)) continue
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) walk(join(dir, entry.name), rel, found)
    else if (entry.isFile()) found.push(rel)
    if (found.length > MAX_ENTRIES)
      throw new CliError(
        EXIT.conversion,
        `${dir}: more than ${MAX_ENTRIES} files, not a package folder`,
        undefined,
        { reason: 'invalid_file' },
      )
  }
}

/** The entries of a package folder, sorted by path. */
export function readPackageFolder(dir: string): PackageEntries {
  const names: string[] = []
  walk(dir, '', names)
  const entries: PackageEntries = new Map()
  for (const name of names.sort()) {
    const buf = readFileSync(join(dir, ...name.split('/')))
    entries.set(name, new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
  }
  return entries
}

const same = (a: Uint8Array, b: Uint8Array) =>
  a.byteLength === b.byteLength && Buffer.from(a).equals(Buffer.from(b))

/** Remove `dir` and its parents up to `root` while they are empty. */
function pruneEmpty(dir: string, root: string): void {
  while (dir.length > root.length && dir.startsWith(root + sep)) {
    if (readdirSync(dir).length) return
    rmdirSync(dir)
    dir = dirname(dir)
  }
}

/**
 * Write `entries` as the folder `dir`: a file whose bytes are unchanged is not touched,
 * a new or changed one is replaced atomically, and a file the package no longer has is
 * removed (dot-entries stay). Refused while a GladOffice tab has the folder open.
 * Returns the paths written and removed.
 */
export async function writePackageFolder(
  dir: string,
  entries: PackageEntries,
): Promise<{ written: string[]; removed: string[] }> {
  for (const name of entries.keys()) assertEntryPath(name)
  await assertNotOpen(realizedPath(dir))
  if (existsSync(dir) && !lstatSync(dir).isDirectory())
    throw new CliError(EXIT.file, `not a folder: ${dir}`, undefined, {
      reason: 'output_exists',
      suggestion: 'write the ZIP form to a file, or choose a folder path',
    })
  mkdirSync(dir, { recursive: true })
  const old = readPackageFolder(dir)
  const written: string[] = []
  const removed: string[] = []
  for (const [name, bytes] of entries) {
    const before = old.get(name)
    if (before && same(before, bytes)) continue
    const path = join(dir, ...name.split('/'))
    mkdirSync(dirname(path), { recursive: true })
    writeOutput(path, bytes)
    written.push(name)
  }
  for (const name of old.keys()) {
    if (entries.has(name)) continue
    const path = join(dir, ...name.split('/'))
    rmSync(path, { force: true })
    pruneEmpty(dirname(path), dir)
    removed.push(name)
  }
  return { written, removed }
}
