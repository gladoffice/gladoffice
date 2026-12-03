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

/**
 * A folder's entry. `other` is one the package code never reads, writes or removes: a link,
 * a device, or (desktop) a name that is not UTF-8, by its lossy name. `size`: a file's bytes,
 * when the listing knows them without reading the file.
 */
export interface PackageEntry {
  name: string
  kind: 'file' | 'directory' | 'other'
  size?: number
}

/** A folder, as small as reading and writing a package needs. */
export interface PackageDirectory {
  readonly name: string
  /** the File System Access (or desktop) handle behind it, kept for the next save */
  readonly handle?: DirectoryHandleLike
  /** refused past `limit` entries while it is read: a package folder is listed with one */
  list(limit?: number): Promise<PackageEntry[]>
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
    async list(limit) {
      // the desktop app counts and refuses natively, its links and odd names listed as `other`
      if (handle.listUpTo) return handle.listUpTo(limit)
      const entries: PackageEntry[] = []
      for await (const entry of handle.values()) {
        if (limit !== undefined && entries.length >= limit) throw tooLarge(handle.name)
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
/** a package folder's listing limit: room for the dot-files beside a full package */
const LISTED = LIMITS.count + 64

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
    for (const entry of await folder.list(LISTED)) {
      if (isDotName(entry.name)) continue
      const path = prefix + entry.name
      if (++seen > LIMITS.count) throw tooLarge(path)
      // a link or an odd name is no entry of the package: never followed or read
      if (entry.kind === 'other') continue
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
 * Write the entries into the folder (docs/spec/gladdoc.md, Package folders): plan, then write.
 * The plan lists the folder once, checks the entries and the folder as it will be, and works
 * out every write and removal; a save it refuses has written and removed nothing. Then only
 * the entries whose bytes differ are written, the manifest last, and the files (and the
 * folders left empty) that are not entries are removed, never a dot-entry, an `other`, or a
 * folder that still holds one. Returns the paths written and removed, and every entry as the
 * folder holds it now (its kept line ends included: what a git folder commits).
 */
export async function writePackageFolder(
  dir: PackageDirectory,
  files: PackageFiles,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  const plan = await planWrite(dir, files)
  const written: string[] = []
  const removed: string[] = []
  const folders = new Map<string, PackageDirectory>([['', dir]])
  const folderAt = async (prefix: string): Promise<PackageDirectory> => {
    const known = folders.get(prefix)
    if (known) return known
    const parent = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
    const made = await (await folderAt(parent)).directory(prefix.slice(parent.length, -1), true)
    folders.set(prefix, made)
    return made
  }
  const removeAt = async (path: string) => {
    const at = path.lastIndexOf('/') + 1
    await (await folderAt(path.slice(0, at))).remove(path.slice(at))
  }
  for (const step of plan.writes) {
    for (const path of step.clear) await removeAt(path)
    const at = step.path.lastIndexOf('/') + 1
    await (await folderAt(step.path.slice(0, at))).write(step.path.slice(at), step.bytes)
    written.push(step.path)
  }
  for (const path of plan.removals) {
    await removeAt(path)
    removed.push(path)
  }
  return { written, removed, entries: plan.entries }
}

/** A destination entry as the plan saw it; dot-entries are kept whole and not entered. */
interface Found {
  kind: 'file' | 'directory' | 'other'
  size?: number
  children?: Map<string, Found>
  /** a folder that holds a dot-entry or an `other` at any depth: never removed */
  keeps?: boolean
  /** a folder the save makes, or a file it writes */
  planned?: boolean
}

interface Plan {
  writes: { path: string; bytes: Uint8Array; clear: string[] }[]
  removals: string[]
  entries: PackageFiles
}

/** the manifests a package's reader starts from: written after every file they name */
const MANIFESTS = ['document.json', 'workbook.json']

/** `mimetype` first, the manifests last, the rest by name */
function writeOrder(files: PackageFiles): string[] {
  const rank = (path: string) => (path === 'mimetype' ? 0 : MANIFESTS.includes(path) ? 2 : 1)
  return [...files.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
}

/** The folder listed once, within the package limits, dot-entries not entered. */
async function survey(
  folder: PackageDirectory,
  prefix: string,
  left: { count: number },
): Promise<Found> {
  const children = new Map<string, Found>()
  let keeps = false
  for (const entry of await folder.list(LISTED)) {
    if (isDotName(entry.name)) {
      keeps = true
      continue
    }
    const path = prefix + entry.name
    if (--left.count < 0) throw tooLarge(path)
    if (entry.kind === 'directory') {
      const inner = await survey(await folder.directory(entry.name), `${path}/`, left)
      keeps ||= inner.keeps === true
      children.set(entry.name, inner)
      continue
    }
    keeps ||= entry.kind === 'other'
    children.set(entry.name, {
      kind: entry.kind,
      ...(entry.size === undefined ? {} : { size: entry.size }),
    })
  }
  return { kind: 'directory', children, keeps }
}

async function planWrite(dir: PackageDirectory, files: PackageFiles): Promise<Plan> {
  // the entries: every name inside the folder, none both a file and a folder of others
  for (const path of files.keys()) if (!safeEntry(path)) throw unsafe(path)
  const folders = new Set<string>()
  for (const path of files.keys())
    for (let at = path.indexOf('/'); at > 0; at = path.indexOf('/', at + 1))
      folders.add(path.slice(0, at))
  for (const path of files.keys()) if (folders.has(path)) throw unsafe(path)
  // the folder as it is, listed once
  const root = await survey(dir, '', { count: LISTED })
  const opened = new Map<string, PackageDirectory>([['', dir]])
  const existing = async (prefix: string): Promise<PackageDirectory> => {
    const known = opened.get(prefix)
    if (known) return known
    const parent = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
    const found = await (await existing(parent)).directory(prefix.slice(parent.length, -1))
    opened.set(prefix, found)
    return found
  }
  // every write: a plain file in the way of a folder, or a folder (with no dot-entry or
  // `other` in it) in the way of a file, is cleared just before
  const plan: Plan = { writes: [], removals: [], entries: new Map() }
  for (const path of writeOrder(files)) {
    const bytes = files.get(path)!
    const parts = path.split('/')
    const name = parts.pop()!
    const clear: string[] = []
    let node = root
    let prefix = ''
    for (const part of parts) {
      let next = node.children!.get(part)
      if (next?.kind === 'other') throw unsafe(path)
      if (next?.kind === 'file') {
        clear.push(prefix + part)
        next = undefined
      }
      if (!next) {
        next = { kind: 'directory', children: new Map(), planned: true }
        node.children!.set(part, next)
      }
      node = next
      prefix += `${part}/`
    }
    const found = node.children!.get(name)
    if (found?.kind === 'other' || (found?.kind === 'directory' && found.keeps)) throw unsafe(path)
    if (found?.kind === 'directory') clear.push(path)
    let old: Uint8Array | undefined
    if (found?.kind === 'file' && !found.planned) {
      // read to compare only when the sizes allow it (CRLF at most doubles the bytes): a
      // huge file the save replaces is never read
      const folder = await existing(prefix)
      const size = found.size ?? (await folder.size?.(name))
      if (size === undefined || size <= 2 * bytes.length) old = await folder.read(name)
    }
    node.children!.set(name, { kind: 'file', planned: true })
    const out = old ? keepLineEnds(name, old, bytes) : bytes
    plan.entries.set(path, out ?? old!)
    if (out) plan.writes.push({ path, bytes: out, clear })
  }
  // every removal, and the folder as it will be, within the reader's limits
  let kept = 0
  const sweep = (node: Found, prefix: string) => {
    for (const [name, child] of node.children!) {
      const path = prefix + name
      if (child.kind === 'other') kept++
      else if (child.kind === 'file') {
        if (!files.has(path)) plan.removals.push(path)
      } else {
        sweep(child, `${path}/`)
        if (folders.has(path)) continue
        if (child.keeps) kept++
        else plan.removals.push(path)
      }
    }
  }
  sweep(root, '')
  if (files.size + folders.size + kept > LIMITS.count) throw tooLarge(dir.name)
  return plan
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
async function folderMimetype(
  dir: PackageDirectory,
  listed?: PackageEntry[],
): Promise<string | undefined> {
  const entries = listed ?? (await dir.list(LISTED))
  const entry = entries.find((e) => e.name === 'mimetype' && e.kind === 'file')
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
  const empty = (listed: PackageEntry[]) => !listed.some((entry) => !isDotName(entry.name))
  // the folder picked is the user's, not a package: listed once, without the package limit
  const listed = await picked.list()
  if (
    (await folderMimetype(picked, listed)) === mimetype ||
    (picked.name.toLowerCase().endsWith(extension) && empty(listed))
  )
    return picked
  const existing = listed.find((entry) => entry.name === name)
  if (existing && existing.kind !== 'directory') throw notAPackage(name)
  const dir = await picked.directory(name, true)
  if (existing) {
    const inside = await dir.list(LISTED)
    if (!empty(inside) && (await folderMimetype(dir, inside)) !== mimetype) throw notAPackage(name)
  }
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
