// SPDX-License-Identifier: Apache-2.0
/**
 * Writes into folders `assets:fetch` fills (template pictures, hosted fonts, the model
 * library's files, the SVG asset library) without writing through a shared hard link.
 * A fetched file is a read-only hard link to the machine's store, one inode shared by
 * every worktree (tools/packs/README.md): writing into it fails, or, as root, changes it
 * everywhere. These helpers remove such a link first, so the write makes a file of the
 * checkout's own. A file nothing else links to is written in place, as before.
 */
import { copyFileSync, lstatSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** Removes `path` when it is a hard link shared with another path; returns whether it did. */
export function unshare(path) {
  let stat
  try {
    stat = lstatSync(path)
  } catch {
    return false
  }
  if (!stat.isFile() || stat.nlink < 2) return false
  rmSync(path)
  return true
}

/** `writeFileSync` that leaves other links to the old file as they were. */
export function writeFileUnshared(path, data, options) {
  unshare(path)
  writeFileSync(path, data, options)
}

/** `copyFileSync` that leaves other links to the old file as they were. */
export function copyFileUnshared(from, to, mode) {
  if (resolve(from) === resolve(to)) return
  unshare(to)
  copyFileSync(from, to, mode)
}
