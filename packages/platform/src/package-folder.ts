// SPDX-License-Identifier: Apache-2.0
/**
 * Package folders (docs/spec/gladdoc.md, Package folders): the entries of a ZIP package
 * whose first entry is a stored `mimetype` (`.gladdoc`, `.glad`) as the files of a folder,
 * and back. The editor never sees a folder: the platform packs one into the ZIP form when
 * it opens it and unpacks the bytes it saves. A save writes only the entries that changed
 * and removes the ones the document no longer has, never a dot-file or dot-folder (`.git`).
 */
import { zipSync, type Zippable } from 'fflate'
import { PlatformError } from './errors'
import { unzipCapped } from './unzip-capped'

/** A package's entries by their `/` path, `mimetype` first. */
export type PackageFiles = Map<string, Uint8Array>

/** A folder, as small as reading and writing a package needs. */
export interface PackageDirectory {
  readonly name: string
  /** the File System Access (or desktop) handle behind it, kept for the next save */
  readonly handle?: DirectoryHandleLike
  list(): Promise<{ name: string; kind: 'file' | 'directory' }[]>
  read(name: string): Promise<Uint8Array>
  write(name: string, bytes: Uint8Array): Promise<void>
  /** a file, or a folder with what it holds */
  remove(name: string): Promise<void>
  directory(name: string, create?: boolean): Promise<PackageDirectory>
}

/** The File System Access directory handle's methods used here (the desktop app's too). */
export interface DirectoryHandleLike {
  readonly kind: 'directory'
  readonly name: string
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string }>
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<{
    getFile(): Promise<File>
    createWritable(): Promise<{
      write(bytes: Uint8Array<ArrayBuffer>): Promise<void>
      close(): Promise<void>
      abort?(reason?: unknown): Promise<void>
    }>
  }>
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>
  isSameEntry?(other: unknown): Promise<boolean>
  queryPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>
}

/** Whether a stored or picked handle is a folder's. */
export const isDirectoryHandle = (handle: unknown): handle is DirectoryHandleLike =>
  (handle as { kind?: unknown } | null)?.kind === 'directory'

/** A File System Access directory handle (or the desktop app's) as a package directory. */
export function fsaDirectory(handle: DirectoryHandleLike): PackageDirectory {
  return {
    name: handle.name,
    handle,
    async list() {
      const entries: { name: string; kind: 'file' | 'directory' }[] = []
      for await (const entry of handle.values())
        entries.push({ name: entry.name, kind: entry.kind })
      return entries
    },
    async read(name) {
      const file = await (await handle.getFileHandle(name)).getFile()
      return new Uint8Array(await file.arrayBuffer())
    },
    async write(name, bytes) {
      const writer = await (await handle.getFileHandle(name, { create: true })).createWritable()
      try {
        await writer.write(new Uint8Array(bytes))
        await writer.close()
      } catch (error) {
        await writer.abort?.(error).catch(() => {})
        throw error
      }
    },
    remove: (name) => handle.removeEntry(name, { recursive: true }),
    async directory(name, create = false) {
      return fsaDirectory(await handle.getDirectoryHandle(name, { create }))
    },
  }
}

const isDotName = (name: string) => name.startsWith('.')
const MTIME = new Date(1980, 0, 1)
/** compressed already: stored, not deflated */
const STORED =
  /\.(?:png|jpe?g|gif|webp|avif|mp3|m4a|aac|ogg|opus|flac|weba|mp4|webm|mov|zip|woff2?)$/i
/** the limits a package is read within (docs/spec/quality.md, Malformed files) */
const LIMITS = { entry: 1024 ** 3, total: 2 * 1024 ** 3, count: 20_000 }

/** Every file below the folder by its `/` path, dot-files and dot-folders skipped. */
export async function readPackageFolder(dir: PackageDirectory): Promise<PackageFiles> {
  const files: PackageFiles = new Map()
  const walk = async (folder: PackageDirectory, prefix: string) => {
    for (const entry of await folder.list()) {
      if (isDotName(entry.name)) continue
      if (entry.kind === 'directory')
        await walk(await folder.directory(entry.name), `${prefix}${entry.name}/`)
      else files.set(prefix + entry.name, await folder.read(entry.name))
    }
  }
  await walk(dir, '')
  return sortedEntries(files)
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, index) => value === b[index])

/**
 * Write the entries into the folder: only those whose bytes differ from what is there; then
 * remove the files (and the folders left empty) that are not entries, never a dot-file or
 * dot-folder. Returns the paths written and removed.
 */
export async function writePackageFolder(
  dir: PackageDirectory,
  files: PackageFiles,
): Promise<{ written: string[]; removed: string[] }> {
  const written: string[] = []
  const removed: string[] = []
  const keep = new Set<string>()
  for (const path of files.keys()) {
    const parts = path.split('/')
    for (let at = 1; at < parts.length; at++) keep.add(`${parts.slice(0, at).join('/')}/`)
  }
  const walk = async (folder: PackageDirectory, prefix: string): Promise<boolean> => {
    const present = new Map((await folder.list()).map((entry) => [entry.name, entry.kind]))
    // this folder's own entries, then its subfolders
    const own = [...files].filter(([path]) => {
      const rest = path.slice(prefix.length)
      return path.startsWith(prefix) && !rest.includes('/')
    })
    for (const [path, bytes] of own) {
      const name = path.slice(prefix.length)
      if (present.get(name) === 'directory') {
        await folder.remove(name)
        present.delete(name)
      }
      if (present.get(name) === 'file' && sameBytes(await folder.read(name), bytes)) continue
      await folder.write(name, bytes)
      written.push(path)
    }
    const subfolders = new Set(
      [...keep]
        .filter(
          (path) =>
            path !== prefix &&
            path.startsWith(prefix) &&
            !path.slice(prefix.length, -1).includes('/'),
        )
        .map((path) => path.slice(prefix.length, -1)),
    )
    let empty = own.length === 0
    for (const name of [...subfolders].sort()) {
      if (present.get(name) === 'file') {
        await folder.remove(name)
        present.delete(name)
      }
      await walk(await folder.directory(name, true), `${prefix}${name}/`)
      empty = false
    }
    for (const [name, kind] of present) {
      if (isDotName(name)) {
        empty = false
        continue
      }
      const path = prefix + name
      if (kind === 'file' ? files.has(path) : subfolders.has(name)) continue
      if (kind === 'directory') {
        // a folder the document no longer uses: its entries go, its dot-files stay
        const inner = await folder.directory(name)
        if (!(await walk(inner, `${path}/`))) continue
      }
      await folder.remove(name)
      removed.push(path)
    }
    return empty && ![...present.keys()].some(isDotName)
  }
  await walk(dir, '')
  return { written, removed }
}

/** `mimetype` first, the other entries by name */
function sortedEntries(files: PackageFiles): PackageFiles {
  const names = [...files.keys()].filter((name) => name !== 'mimetype').sort()
  return new Map(
    [...(files.has('mimetype') ? ['mimetype'] : []), ...names].map((name) => [
      name,
      files.get(name)!,
    ]),
  )
}

/** The ZIP form of the entries: `mimetype` first and stored, the rest sorted, fixed dates. */
export function packPackage(files: PackageFiles): Uint8Array {
  const zippable: Zippable = {}
  for (const [name, bytes] of sortedEntries(files))
    zippable[name] = [
      bytes,
      { level: name === 'mimetype' || STORED.test(name) ? 0 : 6, mtime: MTIME },
    ]
  return zipSync(zippable)
}

/** The entries of a package's ZIP form, within the platform's limits, folders left out. */
export function unpackPackage(bytes: Uint8Array): PackageFiles {
  const entries = unzipCapped(bytes, LIMITS)
  return new Map(Object.entries(entries).filter(([name]) => !name.endsWith('/')))
}

/** The media type a package's `mimetype` entry names, if any. */
export function packageMimetype(files: PackageFiles): string | undefined {
  const entry = files.get('mimetype')
  return entry ? new TextDecoder().decode(entry).trim() : undefined
}

/** The media type the folder's `mimetype` file names, if it has one. */
async function folderMimetype(dir: PackageDirectory): Promise<string | undefined> {
  const entries = await dir.list()
  if (!entries.some((entry) => entry.name === 'mimetype' && entry.kind === 'file')) return
  return new TextDecoder().decode(await dir.read('mimetype')).trim()
}

const notAPackage = (name: string) =>
  new PlatformError(`${name} is not a GladOffice document folder.`, 'not-a-package', 'Save file', {
    params: { name },
  })

/**
 * Where a folder save writes (docs/spec/gladdoc.md, Folder form): the picked folder when it
 * holds a package of this media type, or is empty and named like the file (`*.gladdoc`);
 * else a subfolder `name` in it, refused when that exists and is neither empty nor such a
 * package. A save never removes a file it did not write.
 */
export async function prepareSaveFolder(
  picked: PackageDirectory,
  name: string,
  mimetype: string,
): Promise<PackageDirectory> {
  const extension = /\.[^.]+$/.exec(name)?.[0].toLowerCase() ?? ''
  const empty = async (dir: PackageDirectory) =>
    !(await dir.list()).some((entry) => !isDotName(entry.name))
  const ours = async (dir: PackageDirectory) => (await folderMimetype(dir)) === mimetype
  if (
    (await ours(picked)) ||
    (picked.name.toLowerCase().endsWith(extension) && (await empty(picked)))
  )
    return picked
  const existing = (await picked.list()).find((entry) => entry.name === name)
  if (existing?.kind === 'file') throw notAPackage(name)
  const dir = await picked.directory(name, true)
  if (existing && !(await empty(dir)) && !(await ours(dir))) throw notAPackage(name)
  return dir
}

/**
 * A folder dropped or picked to open: its entries when its `mimetype` names a package
 * GladOffice opens (`accept`), else the error the shell words.
 */
export async function openPackageFolder(
  dir: PackageDirectory,
  accept: readonly string[],
): Promise<PackageFiles> {
  const mimetype = await folderMimetype(dir)
  if (!mimetype || !accept.includes(mimetype)) throw notAPackage(dir.name)
  return readPackageFolder(dir)
}
