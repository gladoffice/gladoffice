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
import type { DirectoryHandleLike } from './directory-handle'
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE } from './zip-head'

/** A package's entries by their `/` path, `mimetype` first. */
export type PackageFiles = Map<string, Uint8Array>

/** A folder, as small as reading and writing a package needs. */
export interface PackageDirectory {
  readonly name: string
  /** the File System Access (or desktop) handle behind it, kept for the next save */
  readonly handle?: DirectoryHandleLike
  /** `size`: a file's bytes, when the listing knows them without reading the file */
  list(): Promise<{ name: string; kind: 'file' | 'directory'; size?: number }[]>
  /** a file's bytes without reading them (a browser's `File` is read only when asked) */
  size?(name: string): Promise<number>
  read(name: string): Promise<Uint8Array>
  write(name: string, bytes: Uint8Array): Promise<void>
  /** a file, or a folder with what it holds */
  remove(name: string): Promise<void>
  directory(name: string, create?: boolean): Promise<PackageDirectory>
}

export { isDirectoryHandle, type DirectoryHandleLike } from './directory-handle'

/** A File System Access directory handle (or the desktop app's) as a package directory. */
export function fsaDirectory(handle: DirectoryHandleLike): PackageDirectory {
  return {
    name: handle.name,
    handle,
    async list() {
      const entries: { name: string; kind: 'file' | 'directory'; size?: number }[] = []
      for await (const entry of handle.values()) {
        // the desktop app's listing gives each file's size; a browser's handle does not
        const { size } = entry as { size?: unknown }
        entries.push({
          name: entry.name,
          kind: entry.kind,
          ...(typeof size === 'number' ? { size } : {}),
        })
      }
      return entries
    },
    async size(name) {
      return (await (await handle.getFileHandle(name)).getFile()).size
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

const tooLarge = (path: string) =>
  new PlatformError(
    `${path} makes the document folder larger than a package may be.`,
    'io-error',
    'Open file',
    {
      params: {
        detail: `${path}: over ${LIMITS.count} files, ${LIMITS.entry} bytes a file or ${LIMITS.total} bytes in all`,
      },
    },
  )

/**
 * Every file below the folder by its `/` path, dot-files and dot-folders skipped, within the
 * limits its ZIP form is read within: each file's size is checked before it is read.
 */
export async function readPackageFolder(dir: PackageDirectory): Promise<PackageFiles> {
  const files: PackageFiles = new Map()
  let total = 0
  // folders count too: an empty one costs a listing
  let seen = 0
  const fits = (size: number) =>
    size <= LIMITS.entry && total + size <= LIMITS.total && files.size < LIMITS.count
  const walk = async (folder: PackageDirectory, prefix: string) => {
    for (const entry of await folder.list()) {
      if (isDotName(entry.name)) continue
      const path = prefix + entry.name
      if (++seen > LIMITS.count) throw tooLarge(path)
      if (entry.kind === 'directory') {
        await walk(await folder.directory(entry.name), `${path}/`)
        continue
      }
      if (!fits(entry.size ?? (await folder.size?.(entry.name)) ?? 0)) throw tooLarge(path)
      const bytes = await folder.read(entry.name)
      if (!fits(bytes.length)) throw tooLarge(path)
      total += bytes.length
      files.set(path, bytes)
    }
  }
  await walk(dir, '')
  return sortedEntries(files)
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, index) => value === b[index])

/** the entries a package writes as text, which a checkout or an editor may give CRLF line ends */
const TEXT_ENTRY = /\.(?:gdt|gst|json|txt|xml|rels|tsv)$|^mimetype$/

/** a file whose every line ends CRLF (and that has a line end) */
function isCrlf(bytes: Uint8Array): boolean {
  let lines = 0
  for (let at = 0; at < bytes.length; at++)
    if (bytes[at] === 10) {
      if (bytes[at - 1] !== 13) return false
      lines++
    }
  return lines > 0
}

/**
 * What to write over the file `old` holds, or undefined when nothing: the packages write LF,
 * and a checkout (`core.autocrlf`, `text eol=crlf`) may have given a text file CRLF line ends.
 * A text file whose only difference is its line ends is not written again, and one that
 * changes keeps its CRLF, so a save shows the lines it changed and not every line.
 */
export function keepLineEnds(
  name: string,
  old: Uint8Array,
  bytes: Uint8Array,
): Uint8Array | undefined {
  if (sameBytes(old, bytes)) return undefined
  if (!TEXT_ENTRY.test(name) || !isCrlf(old)) return bytes
  const out: number[] = []
  for (let at = 0; at < bytes.length; at++) {
    if (bytes[at] === 10 && bytes[at - 1] !== 13) out.push(13)
    out.push(bytes[at]!)
  }
  const crlf = Uint8Array.from(out)
  return sameBytes(old, crlf) ? undefined : crlf
}

/**
 * Write the entries into the folder: only those whose bytes differ from what is there; then
 * remove the files (and the folders left empty) that are not entries, never a dot-file or
 * dot-folder. Returns the paths written and removed, and every entry as the folder holds it
 * now (its kept line ends included: what a git folder commits).
 */
export async function writePackageFolder(
  dir: PackageDirectory,
  files: PackageFiles,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  // every name is checked before anything changes: one that leaves the folder, or names a
  // dot-file the package code never writes (`.git/config`), is refused
  for (const path of files.keys()) if (!safeEntry(path)) throw unsafe(path)
  const written: string[] = []
  const removed: string[] = []
  const entries: PackageFiles = new Map()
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
        // a file now where a folder is: never at the cost of the dot-files kept in it
        if (await holdsDotFiles(await folder.directory(name))) throw unsafe(path)
        await folder.remove(name)
        present.delete(name)
      }
      const old = present.get(name) === 'file' ? await folder.read(name) : undefined
      const out = old ? keepLineEnds(name, old, bytes) : bytes
      // what the folder holds now, its kept line ends included
      entries.set(path, out ?? old!)
      if (!out) continue
      await folder.write(name, out)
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
        // a folder the document no longer uses: its entries go, its dot-files stay, and so
        // does every folder above them
        const inner = await folder.directory(name)
        if (!(await walk(inner, `${path}/`))) {
          empty = false
          continue
        }
      }
      await folder.remove(name)
      removed.push(path)
    }
    return empty && ![...present.keys()].some(isDotName)
  }
  await walk(dir, '')
  return { written, removed, entries }
}

/** A package entry's path: `/`-separated names, none empty, `.`, `..` or a dot-name. */
const safeEntry = (path: string) =>
  !path.includes('\\') && path.split('/').every((name) => name !== '' && !isDotName(name))

const unsafe = (path: string) =>
  new PlatformError(
    `The document cannot be saved as a folder: ${path || 'an entry without a name'} cannot be written there.`,
    'io-error',
    'Save file',
    { params: { detail: `${path}: not a file name inside the document folder` } },
  )

/** Whether a folder holds a dot-file or dot-folder anywhere below it. */
async function holdsDotFiles(folder: PackageDirectory): Promise<boolean> {
  for (const entry of await folder.list()) {
    if (isDotName(entry.name)) return true
    if (entry.kind === 'directory' && (await holdsDotFiles(await folder.directory(entry.name))))
      return true
  }
  return false
}

/** entries a package keeps first, in this order and stored: `mimetype`, and the `.glad`
 * `kind`, which the shell reads without unzipping (docs/spec/editors/design.md) */
const LEADING = ['mimetype', 'kind']

/**
 * The leading entries first, the other entries by name; a final newline a person or a
 * checkout added to `mimetype` (a folder's file, or a git version's) is not part of the entry.
 */
function sortedEntries(files: PackageFiles): PackageFiles {
  const names = [...files.keys()].filter((name) => !LEADING.includes(name)).sort()
  const mimetype = packageMimetype(files)
  return new Map(
    [...LEADING.filter((name) => files.has(name)), ...names].map((name) => [
      name,
      name === 'mimetype' ? new TextEncoder().encode(mimetype) : files.get(name)!,
    ]),
  )
}

/** The ZIP form of the entries: `mimetype` (and `kind`) first and stored, the rest sorted,
 * fixed dates: the same entries give the same bytes. */
export function packPackage(files: PackageFiles): Uint8Array {
  const zippable: Zippable = {}
  for (const [name, bytes] of sortedEntries(files))
    zippable[name] = [
      bytes,
      { level: LEADING.includes(name) || STORED.test(name) ? 0 : 6, mtime: MTIME },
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
  const entry = (await dir.list()).find((e) => e.name === 'mimetype' && e.kind === 'file')
  if (!entry) return
  // a media type is a short line: a larger file is no package's, and is never read
  if ((entry.size ?? (await dir.size?.('mimetype')) ?? 0) > MIMETYPE_MAX) return
  return new TextDecoder().decode(await dir.read('mimetype')).trim()
}

const MIMETYPE_MAX = 256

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

/** The packages whose folder form opens (docs/spec/gladdoc.md, Folder form). */
const FOLDER_PACKAGES = [GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE, GLAD_MIMETYPE]

/** A package folder's handle read as the package's ZIP bytes and media type (the platform). */
export async function readFolderHandle(
  handle: DirectoryHandleLike,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const files = await openPackageFolder(fsaDirectory(handle), FOLDER_PACKAGES)
  return { bytes: packPackage(files), mimeType: packageMimetype(files)! }
}

/** The package's ZIP bytes written into a folder's handle, only the changed entries. */
export async function writeFolderHandle(
  handle: DirectoryHandleLike,
  bytes: Uint8Array,
): Promise<PackageFiles> {
  return (await writePackageFolder(fsaDirectory(handle), unpackPackage(bytes))).entries
}

/** Where a folder Save As of `name` writes, in the folder the user picked (`prepareSaveFolder`). */
export async function saveFolderHandle(
  picked: DirectoryHandleLike,
  name: string,
  bytes: Uint8Array,
): Promise<DirectoryHandleLike> {
  const mimetype = packageMimetype(unpackPackage(bytes)) ?? ''
  return (await prepareSaveFolder(fsaDirectory(picked), name, mimetype)).handle!
}
