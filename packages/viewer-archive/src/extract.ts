// SPDX-License-Identifier: Apache-2.0
/**
 * Extract and Save As ZIP (docs/spec/viewers.md, Archive): into a folder the user picks
 * where the browser can write one (File System Access), else as a download: one file as
 * itself, several as one zip. Paths are sanitized, so nothing lands outside the folder.
 */
import type { OfficeFile } from '@gladoffice/platform'
import { ArchiveError, safePath, type Archive, type Entry } from './archive'

/** the part of a directory handle extraction uses */
export interface Folder {
  getDirectoryHandle(name: string, options: { create: true }): Promise<Folder>
  getFileHandle(
    name: string,
    options: { create: true },
  ): Promise<{
    createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }>
  }>
}

type Picker = (options: { mode: 'readwrite' }) => Promise<Folder>

/** the browser's folder picker, where it has one */
export function folderPicker(): Picker | undefined {
  const picker = (globalThis as { showDirectoryPicker?: Picker }).showDirectoryPicker
  return picker && ((options) => picker.call(globalThis, options))
}

/** the files that may be unpacked */
export const extractable = (entries: Entry[]) => entries.filter((e) => !e.dir && !e.blocked)

/** writes each file under `folder` at its sanitized path */
export async function extractTo(
  folder: Folder,
  entries: Entry[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const files = extractable(entries)
  let done = 0
  for (const entry of files) {
    const parts = safePath(entry.path)
    const name = parts.pop()
    if (!name) continue
    let dir = folder
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
    const writable = await (await dir.getFileHandle(name, { create: true })).createWritable()
    await writable.write(await entry.read())
    await writable.close()
    done++
    onProgress?.(done, files.length)
  }
  return done
}

/** a zip of the files (and folders), at their sanitized paths */
export async function zipOf(entries: Entry[]): Promise<Uint8Array> {
  const { zipSync } = await import('fflate')
  const tree: Record<string, Uint8Array | [Uint8Array, { mtime?: Date; level?: 0 }]> = {}
  for (const entry of entries) {
    const path = safePath(entry.path).join('/')
    if (!path) continue
    if (entry.dir) {
      tree[`${path}/`] = new Uint8Array(0)
      continue
    }
    if (entry.blocked) throw new ArchiveError('tooLarge')
    const mtime =
      entry.modified && entry.modified.getFullYear() >= 1980 ? entry.modified : undefined
    tree[path] = [await entry.read(), mtime ? { mtime } : {}]
  }
  return zipSync(tree, { level: 6 })
}

/** Save As ZIP: a zip stays as it is; any other archive is rewritten as one */
export async function saveAsZip(archive: Archive, original: Uint8Array): Promise<Uint8Array> {
  if (archive.format === 'zip') return original
  return zipOf(archive.entries)
}

/** a file for the shell to save or open */
export function officeFile(name: string, bytes: Uint8Array, lastModified = Date.now()): OfficeFile {
  return {
    id: `archive-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name,
    bytes,
    mimeType: name.endsWith('.zip') ? 'application/zip' : 'application/octet-stream',
    lastModified,
  }
}
