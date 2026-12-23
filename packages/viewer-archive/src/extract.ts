// SPDX-License-Identifier: Apache-2.0
/**
 * Extract and Save As ZIP (docs/spec/viewers.md, Archive): into a folder the user picks
 * where the browser can write one (File System Access), else as a download: one file as
 * itself, several as one zip. Paths are sanitized, so nothing lands outside the folder.
 */
import type { OfficeFile } from '@gladoffice/platform'
import { inSlices } from '@gladoffice/platform/slices'
import { safePath, type Archive, type Entry } from './archive'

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

/** an entry's bytes, or null when it cannot be unpacked (blocked, unknown method, damaged) */
async function bytesOf(entry: Entry): Promise<Uint8Array | null> {
  if (entry.blocked) return null
  try {
    return await entry.read()
  } catch {
    return null
  }
}

async function write(folder: Folder, parts: string[], name: string, bytes: Uint8Array) {
  let dir = folder
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
  const writable = await (await dir.getFileHandle(name, { create: true })).createWritable()
  await writable.write(bytes)
  await writable.close()
}

/**
 * writes each file under `folder` at its sanitized path; an entry that cannot be unpacked
 * or written (a folder of that name, a name refused, a full disk) is skipped and named in
 * `skipped`, the rest are still written; `writeError` is the first write's failure
 */
export async function extractTo(
  folder: Folder,
  entries: Entry[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ written: number; skipped: string[]; writeError?: unknown }> {
  const files = entries.filter((e) => !e.dir)
  const skipped: string[] = []
  let writeError: unknown
  let written = 0
  let done = 0
  for (const entry of files) {
    const parts = safePath(entry.path)
    const name = parts.pop()
    const bytes = name ? await bytesOf(entry) : null
    if (name && bytes) {
      try {
        await write(folder, parts, name, bytes)
        written++
      } catch (error) {
        writeError ??= error
        skipped.push(entry.path)
      }
    } else if (name) skipped.push(entry.path)
    onProgress?.(++done, files.length)
  }
  return { written, skipped, ...(writeError === undefined ? {} : { writeError }) }
}

/**
 * a zip of the files (and folders), at their sanitized paths; an entry that cannot be
 * unpacked is left out and named in `skipped`
 */
export async function zipOf(entries: Entry[]): Promise<{ bytes: Uint8Array; skipped: string[] }> {
  // by path: two entries of one sanitized path are one file, the last
  const files = new Map<string, { bytes: Uint8Array; mtime?: Date }>()
  const skipped: string[] = []
  for (const entry of entries) {
    const path = safePath(entry.path).join('/')
    if (!path) continue
    if (entry.dir) {
      files.set(`${path}/`, { bytes: new Uint8Array(0) })
      continue
    }
    const bytes = await bytesOf(entry)
    if (!bytes) {
      skipped.push(entry.path)
      continue
    }
    const mtime =
      entry.modified && entry.modified.getFullYear() >= 1980 ? entry.modified : undefined
    files.set(path, { bytes, ...(mtime ? { mtime } : {}) })
  }
  const { packZip } = await import('./zip-write')
  return { bytes: await inSlices(packZip(files)), skipped }
}

/** Save As ZIP: a zip stays as it is; any other archive is rewritten as one */
export async function saveAsZip(
  archive: Archive,
  original: Uint8Array,
): Promise<{ bytes: Uint8Array; skipped: string[] }> {
  if (archive.format === 'zip') return { bytes: original, skipped: [] }
  return zipOf(archive.entries)
}

/** one entry as a file of its own name (Extract of one file) */
export async function entryFile(entry: Entry): Promise<OfficeFile> {
  const name = safePath(entry.path).pop() ?? 'file'
  return officeFile(name, await entry.read(), entry.modified?.getTime())
}

/** the archive's name without its archive extensions (`pack.tar.gz` → `pack`) */
export const stem = (name: string) => name.replace(/(\.tar)?\.(zip|7z|tar|gz|tgz)$/i, '') || name

/** a file for the shell to save or open */
export function officeFile(name: string, bytes: Uint8Array, lastModified = Date.now()): OfficeFile {
  return {
    id: `archive-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name,
    bytes,
    mimeType: /\.zip$/i.test(name) ? 'application/zip' : 'application/octet-stream',
    lastModified,
  }
}
