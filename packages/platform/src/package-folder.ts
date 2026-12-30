// SPDX-License-Identifier: Apache-2.0
/**
 * Package folders (docs/spec/gladdoc.md, Package folders): the entries of a ZIP package
 * whose first entry is a stored `mimetype` (`.gladdoc`, `.glad`) as the files of a folder,
 * and back. The editor never sees a folder: the platform packs one into the ZIP form when
 * it opens it and unpacks the bytes it saves. A save writes the entries that changed in
 * place, never moving anything, and removes only what the folder's previous package lists,
 * as its own format reads it, one file at a time, then the folders left empty; never a
 * dot-entry (`.git`), a link, a file the system leaves (`Thumbs.db`, `desktop.ini`), or
 * anything that came into the folder after the listing. Of an audio project only what
 * GladOffice owns is read, written or removed (docs/format/gladaudio.md, The package).
 */
import { zipSync, type Zippable } from 'fflate'
import { readAudioFolder, writeAudioEntries } from './audio-folder'
import { unzipAudioPackage } from './audio-package'
import { PlatformCancelledError, PlatformError } from './errors'
import * as saving from './folder-writes'
import { sameBytes } from './same-bytes'
import { unzipCapped } from './unzip-capped'
import { assertWritableTarget } from './write-guard'
import type { DirectoryHandleLike } from './directory-handle'
import {
  classifyListing,
  entryCount,
  FOLDER_LIMITS,
  foldName,
  GLAD_MEDIA,
  namesOf,
  PackageOverLimits,
  type ListedName,
  type PackageFormat,
  type PackageListing,
} from './package-entries'
import { folderWork, packageFormat, type FolderWork } from './package-formats'
import {
  GLAD_MIMETYPE,
  GLADAUDIO_MIMETYPE,
  GLADDOC_MIMETYPE,
  GLADSHEET_MIMETYPE,
  storedMimetype,
} from './zip-head'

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
  /** a file's bytes, refused past `max` on the file as opened */
  read(name: string, max?: number): Promise<Uint8Array>
  write(name: string, bytes: Uint8Array): Promise<void>
  /** the entry looked at again and removed only when it is still of `kind`: a regular file,
   * or a folder only when it is empty; never recursive, anything else is left as it is */
  remove(name: string, kind: 'file' | 'directory'): Promise<void>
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
    async read(name, max) {
      // the desktop app reads at most `max + 1` bytes of the file it opens
      if (handle.readUpTo) return handle.readUpTo(name, max)
      const file = await (await handle.getFileHandle(name)).getFile()
      // the opened file's size, never one listed before it
      if (max !== undefined && file.size > max) throw tooLarge(name)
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
    async remove(name, kind) {
      // the desktop app looks at the entry again natively, a link never followed
      if (handle.removeKind) return handle.removeKind(name, kind)
      // a browser: the entry must still open as that kind; gone, or of another kind now, it
      // is left, and any other error (permission withdrawn) fails the save
      try {
        await (kind === 'file' ? handle.getFileHandle(name) : handle.getDirectoryHandle(name))
        await handle.removeEntry(name)
      } catch (error) {
        // a folder that is not empty is left as it is: never recursive
        if (LEFT.includes(errorName(error))) return
        throw error
      }
    },
    async directory(name, create = false) {
      return fsaDirectory(await handle.getDirectoryHandle(name, { create }))
    },
  }
}

/** what a browser says of an entry gone, of another kind now, or a folder not empty: left */
const LEFT = ['NotFoundError', 'TypeMismatchError', 'InvalidModificationError']
const errorName = (error: unknown) => String((error as { name?: unknown } | null)?.name)

const isDotName = (name: string) => name.startsWith('.')

/** a file an operating system leaves in folders (the dot-files aside): never an entry */
export const isFolderJunk = (name: string) => /^(?:thumbs\.db|desktop\.ini|icon\r)$/i.test(name)

/** a name a folder reader skips and a save never removes */
const isSkipped = (name: string) => isDotName(name) || isFolderJunk(name)

const MTIME = new Date(1980, 0, 1)
/** compressed already: stored, not deflated */
const STORED =
  /\.(?:png|jpe?g|gif|webp|avif|mp3|m4a|aac|ogg|opus|flac|weba|qta|mp4|webm|mov|zip|woff2?)$/i
/** the limits a package is read within (docs/spec/quality.md, Malformed files) */
const LIMITS = { entry: 1024 ** 3, total: 2 * 1024 ** 3, count: 20_000 }
/** a package folder's listing limit: room for the dot-files beside a full package */
const LISTED = LIMITS.count + 64
/** the longest name part and path a save writes, in UTF-8 bytes */
const NAME_BYTES = 255
const PATH_BYTES = 1024

// a name stands in quotes in every message, so a bug report can leave it out (report-text.ts)
const tooLarge = (path: string, limits = LIMITS) =>
  new PlatformError(
    `"${path}" makes the document folder larger than a package may be.`,
    'io-error',
    'Open file',
    {
      params: {
        detail: `"${path}": over ${limits.count} files, ${limits.entry} bytes a file or ${limits.total} bytes in all`,
      },
    },
  )

/** the limits a package of `mimetype` is read again within (`FOLDER_LIMITS`), else the folder's */
function limitsOf(mimetype: string | undefined): typeof LIMITS {
  const own = mimetype === undefined ? undefined : FOLDER_LIMITS[mimetype]
  return own ? { entry: own.maxPartBytes, total: own.maxTotalBytes, count: own.maxParts } : LIMITS
}

/**
 * Every file below the folder by its `/` path, dot-files, dot-folders and system files
 * skipped, within the limits its ZIP form is read within: each file's size is checked before
 * it is read, and the read itself stops at the limit. Of an audio project only what
 * GladOffice owns (`readAudioFolder`).
 */
export async function readPackageFolder(dir: PackageDirectory): Promise<PackageFiles> {
  if ((await folderMimetype(dir, undefined, true)) === GLADAUDIO_MIMETYPE)
    return sortedEntries(await readAudioFolder(dir))
  const files: PackageFiles = new Map()
  let total = 0
  // folders count too: an empty one costs a listing
  let seen = 0
  const fits = (size: number) =>
    size <= LIMITS.entry && total + size <= LIMITS.total && files.size < LIMITS.count
  const walk = async (folder: PackageDirectory, prefix: string) => {
    for (const entry of await folder.list(LISTED)) {
      if (isSkipped(entry.name)) continue
      const path = prefix + entry.name
      if (++seen > LIMITS.count) throw tooLarge(path)
      // a link or an odd name is no entry of the package: never followed or read
      if (entry.kind === 'other') continue
      if (entry.kind === 'directory') {
        await walk(await folder.directory(entry.name), `${path}/`)
        continue
      }
      if (!fits(entry.size ?? (await folder.size?.(entry.name)) ?? 0)) throw tooLarge(path)
      const bytes = await folder.read(entry.name, Math.min(LIMITS.entry, LIMITS.total - total))
      if (!fits(bytes.length)) throw tooLarge(path)
      total += bytes.length
      files.set(path, bytes)
    }
  }
  await walk(dir, '')
  return sortedEntries(files)
}

/** the entries a package writes as text, which a checkout or an editor may give CRLF line ends */
export const TEXT_ENTRY = /\.(?:gdt|gst|json|txt|xml|rels|tsv)$|^mimetype$/

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
/** the folder part of a path, with its final `/` (`''` at the top) */
const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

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
 * The bytes with every lone LF made CRLF, in one buffer of its final size, refused past `max`
 * before that buffer is made; bytes without a lone LF are returned as they are.
 */
function toCrlf(bytes: Uint8Array, max = Infinity, path = ''): Uint8Array {
  let lone = 0
  for (let at = 0; at < bytes.length; at++)
    if (bytes[at] === 10 && bytes[at - 1] !== 13 && bytes.length + ++lone > max)
      throw tooLarge(path)
  if (!lone) return bytes
  const out = new Uint8Array(bytes.length + lone)
  let to = 0
  for (let at = 0; at < bytes.length; at++) {
    if (bytes[at] === 10 && bytes[at - 1] !== 13) out[to++] = 13
    out[to++] = bytes[at]!
  }
  return out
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
  max = Infinity,
): Uint8Array | undefined {
  if (sameBytes(old, bytes)) return undefined
  if (!TEXT_ENTRY.test(name) || !isCrlf(old)) return bytes
  const crlf = toCrlf(bytes, max, name)
  return sameBytes(old, crlf) ? undefined : crlf
}

/** The text entries with CRLF line ends: what a later save of the same folder writes CRLF. */
export function crlfEntries(files: PackageFiles): Set<string> {
  return new Set(
    [...files]
      .filter(([path, bytes]) => TEXT_ENTRY.test(baseName(path)) && isCrlf(bytes))
      .map(([path]) => path),
  )
}

/**
 * Write the entries into the folder (docs/spec/gladdoc.md, Package folders): plan, then
 * write. The plan lists the folder once, checks the entries and the folder as it will be,
 * and works out every write and removal; a save it refuses has written and removed nothing,
 * and nothing is ever moved. After every write, GladOffice removes only what the folder's
 * previous manifest lists, each file looked at again as it goes, then the folders left
 * empty. `lineEnds`: the text entries read or
 * written with CRLF line ends, kept so; without it a text file there is read again to tell.
 * Returns the paths written and removed, and every entry as the folder holds it now (its line
 * ends included: what a git folder commits). Never into a folder that holds a package of
 * another kind (`assertSameKind`); an audio project's only through `writeAudioFolder`.
 */
export async function writePackageFolder(
  dir: PackageDirectory,
  files: PackageFiles,
  lineEnds?: ReadonlySet<string>,
  format?: PackageFormat,
  /** the last look before the first write, at the files to be replaced or removed */
  look?: (paths: string[]) => Promise<void>,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  await assertSameKind(dir, files)
  if (packageMimetype(files) === GLADAUDIO_MIMETYPE) {
    await look?.(['project.json'])
    return writeAudioFolder(dir, files)
  }
  const plan = await planWrite(dir, files, lineEnds, format)
  await look?.([...plan.writes.filter((w) => !w.fresh).map((w) => w.path), ...plan.removals])
  return carryOut(dir, plan)
}

/**
 * Refuse to write `files` into a folder that holds a package of another kind: what one kind
 * of package removes as no longer its own is another kind's (an audio project's notes.txt).
 * The folder's own `mimetype` says its kind; a folder without one takes the package's.
 */
export async function assertSameKind(dir: PackageDirectory, files: PackageFiles): Promise<void> {
  const there = await folderMimetype(dir, undefined, true)
  if (there !== undefined && there !== packageMimetype(files))
    throw new PlatformError(
      `${dir.name} holds another kind of GladOffice document; choose another name.`,
      'other-kind',
      'Save file',
      { params: { name: dir.name } },
    )
}

/**
 * An audio project into its folder (docs/format/gladaudio.md, The package; `audio-folder.ts`):
 * only what GladOffice owns is written, replaced or removed. Returns, as `writePackageFolder`,
 * the owned entries as the folder holds them now.
 */
export async function writeAudioFolder(
  dir: PackageDirectory,
  files: PackageFiles,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  const done = await writeAudioEntries(dir, files, keepLineEnds)
  return { ...done, entries: sortedEntries(done.entries) }
}

/** A destination entry as the save's own listing found it, `name` as the folder spells it. */
interface Found {
  name: string
  kind: 'file' | 'directory' | 'other'
  size?: number
  /** a folder's entries by their case-folded name */
  children?: Map<string, Found>
  /** a folder's dot-entries and system files: counted and kept, never entered */
  dots?: number
  /** a file this save writes, or a folder it makes */
  planned?: boolean
}

interface Plan {
  writes: saving.FolderWrite[]
  /** the folders the writes make, parents first */
  made: string[]
  /** the owned files the document no longer has, by the paths the folder spells */
  removals: string[]
  /** the folders that held them, deepest first: removed when they are left empty */
  emptied: string[]
  entries: PackageFiles
  before: saving.Before
}

/** A name as every volume may compare it, in the platform and the CLI alike (`foldName`). */
const fold = foldName

/** What the save could not make without the format's reader refusing the folder: refused. */
const refusedAsLeft = (reason: string) => {
  const detail = `${reason}. Save it under another name, or move a file that is not part of the document, as an interrupted save leaves, out of the folder.`
  const message = `The document cannot be saved into this folder as it is: ${detail}`
  return new PlatformError(message, 'io-error', 'Save file', { params: { detail } })
}

/** What a save could only make by moving an entry or changing its kind: refused. */
const notInPlace = (path: string, wait = '') => refusedAsLeft(`"${path}" is in the way${wait}`)

/**
 * What the folder's previous package lists (docs/spec/gladdoc.md, Ownership), as its own
 * format reads it: none unless its `mimetype` names the package being saved, a format is
 * registered for it, and its reader reads the old entries as a package.
 */
async function previousOwner(
  listing: PackageListing,
  mimetype: string | undefined,
  format: PackageFormat | undefined,
  stopped: saving.StoppedSave,
): Promise<(path: string) => boolean> {
  const none = () => false
  if (!format || !mimetype || !listing.names.includes('mimetype')) return none
  try {
    const own = await listing.read('mimetype')
    if (own.length > MIMETYPE_MAX || new TextDecoder().decode(own).trim() !== mimetype) return none
    const listed = await saving.listedDespite(stopped, format, listing)
    return listed ? (path) => listed.has(path) : none
  } catch (error) {
    if (error instanceof PackageOverLimits) return none
    throw error
  }
}

/** The files of a surveyed folder by their `/` path, as the listing found them. */
function filesOf(node: Found, prefix = '', out = new Map<string, Found>()): Map<string, Found> {
  for (const child of node.children!.values()) {
    const path = prefix + child.name
    if (child.kind === 'directory') filesOf(child, `${path}/`, out)
    else if (child.kind === 'file') out.set(path, child)
  }
  return out
}

/** The folder listed once, within the package limits, dot-entries counted and not entered. */
async function survey(
  folder: PackageDirectory,
  prefix: string,
  left: { count: number; names: ListedName[] },
): Promise<Found> {
  const node: Found = { name: folder.name, kind: 'directory', children: new Map(), dots: 0 }
  for (const entry of await folder.list(LISTED)) {
    // a system file anywhere (media/Thumbs.db) is skipped as the reader skips it: taken for an
    // entry, the save removed it or refused it as bad media
    if (isSkipped(entry.name)) {
      node.dots!++
      continue
    }
    const path = prefix + entry.name
    if (--left.count < 0) throw tooLarge(path)
    // every entry for the name rule (`classifyListing`, after the listing, which refuses an
    // `other` and a twin): the tree is never built past either
    left.names.push({ path, kind: entry.kind })
    if (entry.kind === 'other' || node.children!.has(fold(entry.name))) continue
    let child: Found
    if (entry.kind === 'directory') {
      child = await survey(await folder.directory(entry.name), `${path}/`, left)
      child.name = entry.name
    } else {
      child = { name: entry.name, kind: entry.kind }
      if (entry.size !== undefined) child.size = entry.size
    }
    node.children!.set(fold(entry.name), child)
  }
  return node
}

/**
 * A folder listed once, nothing read: its tree, its files by path, a bounded reader of one
 * file, and a file's size from the listing, else from its metadata (its bytes are not read).
 */
export async function listFolder(
  dir: PackageDirectory,
  operation: string,
  incoming: Iterable<string> = [],
) {
  const left = { count: LISTED, names: [] as ListedName[] }
  const root = await survey(dir, '', left)
  // the name rule over the listing and the names a save writes, before anything is read
  // (a save's names among themselves: one that folds like a listed name is the plan's
  // "save under another name", `planWrite`)
  const problem = classifyListing(left.names) ?? classifyListing(namesOf(incoming))
  if (problem?.reason === 'other') throw notPackageFile(problem.path, operation)
  if (problem?.reason === 'bom') throw markedName(problem.path, operation)
  if (problem?.reason === 'separator') throw separatorName(problem.path, operation)
  if (problem?.reason === 'twins') throw caseTwins(problem.twin, problem.path, operation)
  const listed = filesOf(root)
  const opened = new Map<string, PackageDirectory>([['', dir]])
  const existing = async (prefix: string): Promise<PackageDirectory> => {
    const known = opened.get(prefix)
    if (known) return known
    const parent = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
    const found = await (await existing(parent)).directory(prefix.slice(parent.length, -1))
    opened.set(prefix, found)
    return found
  }
  const readListed = async (path: string, max = LIMITS.entry) =>
    (await existing(parentOf(path))).read(baseName(path), max)
  const sizeOf = async (path: string, found: Found) =>
    found.size ?? (await (await existing(parentOf(path))).size?.(found.name))
  return { root, listed, readListed, sizeOf }
}

async function planWrite(
  dir: PackageDirectory,
  files: PackageFiles,
  lineEnds: ReadonlySet<string> | undefined,
  given: PackageFormat | undefined,
): Promise<Plan> {
  // the entries: names inside the folder, none twice in another case, none both a file and
  // a folder of others
  const keys = new Map<string, string>()
  const folders = new Map<string, string>()
  for (const path of files.keys()) {
    if (!safeEntry(path) || keys.has(fold(path))) throw unsafe(path)
    keys.set(fold(path), path)
  }
  for (const path of files.keys())
    for (let at = path.indexOf('/'); at > 0; at = path.indexOf('/', at + 1)) {
      const folder = path.slice(0, at)
      const known = folders.get(fold(folder))
      if (known !== undefined && known !== folder) throw unsafe(path)
      folders.set(fold(folder), folder)
    }
  for (const [key, path] of keys) if (folders.has(key)) throw unsafe(path)
  // the folder as it is, listed once, and what its previous package lists: the format reads
  // only the text it needs (a manifest, a page), each file within the entry limit
  const { root, listed, readListed, sizeOf } = await listFolder(dir, 'Save file', files.keys())
  const mimetype = packageMimetype(files)
  const limits = limitsOf(mimetype)
  const format = given ?? (mimetype ? await packageFormat(mimetype) : undefined)
  // what the previous package owns, as its reader opens it (`openPackageFolder`): each text
  // file the format reads held to the limit by its listed size before it is read; a package
  // its reader would refuse by the owned files' listed sizes owns nothing. A file beside it
  // is never read nor held to the limits.
  const size = async (path: string) => {
    const found = listed.get(path)
    return (found && (await sizeOf(path, found))) ?? 0
  }
  const read = async (path: string) => {
    if ((await size(path)) > limits.entry) throw tooLarge(path, limits)
    return readListed(path)
  }
  const names = [...listed.keys()]
  const stopped = await saving.stoppedSave(names, readListed)
  const { left, unlisted, note, wait } = stopped
  let owns = await previousOwner({ names, read, size }, mimetype, format, stopped)
  const owned = names.filter(owns)
  let held = 0
  let readable = entryCount(owned) <= limits.count
  for (const path of owned) {
    const bytes = await size(path)
    held += bytes
    if (bytes > limits.entry || held > limits.total) readable = false
  }
  const manifest = readable ? owns : () => false
  owns = (path) => left.has(path) || manifest(path)
  const before = { note, hidden: [...unlisted].filter((path) => !manifest(path)) }
  const plan: Plan = { writes: [], made: [], removals: [], emptied: [], entries: new Map(), before }
  let total = 0
  for (const path of saving.writeOrder(files.keys())) {
    const bytes = files.get(path)!
    const parts = path.split('/')
    const name = parts.pop()!
    let node = root
    let actual = ''
    for (const part of parts) {
      let next = node.children!.get(fold(part))
      // a file or a link where a folder goes, or a folder spelled otherwise: never moved
      if (next && (next.kind !== 'directory' || next.name !== part))
        throw notInPlace(actual + next.name)
      if (!next) {
        next = { name: part, kind: 'directory', children: new Map(), dots: 0, planned: true }
        plan.made.push(actual + part)
        node.children!.set(fold(part), next)
      }
      node = next
      actual += `${part}/`
    }
    const found = node.children!.get(fold(name))
    // a folder or a link where a file goes, or a file spelled otherwise: never moved
    if (found && (found.kind !== 'file' || found.name !== name))
      throw notInPlace(actual + found.name)
    // line ends as the folder was read (`lineEnds`), never found by reading the old file
    const text = TEXT_ENTRY.test(name)
    let out = text && lineEnds?.has(path) ? toCrlf(bytes, LIMITS.entry, path) : bytes
    let same = false
    if (found) {
      // a file the previous package does not list is never written over nor made the
      // package's, even with the same bytes (the CLI's rule too), but for what a stopped save left
      if (!owns(path)) {
        const now = await sizeOf(path, found)
        if (!(await saving.isLeftover(path, now, out, () => readListed(path, now)))) {
          // a leftover page makes the old package unreadable, so it owns nothing: name that
          // file, not the first one of the package's own
          const unread = !owned.length && listed.has('mimetype')
          const reason = unread && (await format?.refuses({ names, read, size }))
          throw reason ? refusedAsLeft(reason + wait) : notInPlace(path, wait)
        }
      }
      // a medium is named by its bytes' hash: the same name at the same listed size holds the
      // same bytes, never read; at another size it is written again (a damaged one repaired)
      if (GLAD_MEDIA.test(path)) same = (await sizeOf(path, found)) === out.length
      else if (!lineEnds && text) {
        // a folder whose read was not recorded: its text file read again, within the limit
        const before = await readListed(path)
        const kept = keepLineEnds(name, before, bytes, LIMITS.entry)
        same = kept === undefined
        out = kept ?? before
      } else {
        // compared only at the same size, and read no further than it: a huge file the save
        // replaces is never read
        const size = await sizeOf(path, found)
        if (size === undefined || size === out.length) {
          const before = await readListed(path, out.length).catch(() => undefined)
          same = before !== undefined && sameBytes(before, out)
        }
      }
    }
    total += out.length
    if (out.length > limits.entry || total > limits.total) throw tooLarge(path, limits)
    node.children!.set(fold(name), { name, kind: 'file', planned: true })
    plan.entries.set(path, out)
    if (!same) plan.writes.push({ path, bytes: out, fresh: !found })
  }
  // the owned files the document no longer has, then the folders that held only such files;
  // says whether anything stays in `node`
  const sweep = (node: Found, actual: string, key: string): boolean => {
    let stays = (node.dots ?? 0) > 0
    for (const [childKey, child] of node.children!) {
      const path = actual + child.name
      if (child.kind === 'file' && !child.planned && owns(path)) {
        plan.removals.push(path)
        node.children!.delete(childKey)
        continue
      }
      if (child.kind === 'directory' && !child.planned) {
        const before = plan.removals.length
        const kept = sweep(child, `${path}/`, `${key}${childKey}/`)
        if (!kept && plan.removals.length > before && !folders.has(key + childKey)) {
          plan.emptied.push(path)
          node.children!.delete(childKey)
          continue
        }
      }
      stays = true
    }
    return stays
  }
  sweep(root, '', '')
  // the folder as it will be must open again: every folder within its listing limit, its
  // dot-entries counted, and the visible entries within the package's (the tree holds every
  // entry: the name rule refused a twin and an `other`)
  let visible = 0
  const count = (node: Found, path: string) => {
    if (node.children!.size + (node.dots ?? 0) > LISTED) throw tooLarge(path || dir.name)
    for (const child of node.children!.values()) {
      visible++
      if (child.kind === 'directory') count(child, `${path}${child.name}/`)
    }
  }
  count(root, '')
  if (visible > LIMITS.count) throw tooLarge(dir.name)
  // the package as it will be, the owned files the save keeps included, by their names and
  // listed sizes (no medium read): within the limits its reader opens it with
  // (`FOLDER_LIMITS`: a file, the files, the bytes in all; a file beside the package is not
  // its reader's), and opened by the format's structural check, which reads only the text
  // its reader reads
  const removed = new Set(plan.removals)
  const kept = [...listed].filter(([path]) => !plan.entries.has(path) && !removed.has(path))
  const keptOwned = kept.filter(([path]) => owns(path))
  if (entryCount([...plan.entries.keys(), ...keptOwned.map(([path]) => path)]) > limits.count)
    throw tooLarge(dir.name, limits)
  let all = 0
  for (const bytes of plan.entries.values()) all += bytes.length
  for (const [path, found] of keptOwned) {
    const size = (await sizeOf(path, found)) ?? 0
    if (size > limits.entry || (all += size) > limits.total) throw tooLarge(path, limits)
  }
  const reason = await format?.refuses({
    names: [...plan.entries.keys(), ...kept.map(([path]) => path)],
    read: async (path) => plan.entries.get(path) ?? readListed(path),
    size: (path) => plan.entries.get(path)?.length ?? size(path),
  })
  if (reason) throw refusedAsLeft(reason + wait)
  return plan
}

/** Carry the plan out: the writes in order, then, only once every write has succeeded, the
 * owned files, each looked at again as it goes, then the folders left empty. */
async function carryOut(
  dir: PackageDirectory,
  plan: Plan,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  const folders = new Map<string, PackageDirectory>([['', dir]])
  const folderAt = async (prefix: string, create: boolean): Promise<PackageDirectory> => {
    const known = folders.get(prefix)
    if (known) return known
    const parent = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
    const folder = await folderAt(parent, create)
    const found = await folder.directory(prefix.slice(parent.length, -1), create)
    folders.set(prefix, found)
    return found
  }
  const write = async (path: string, bytes: Uint8Array) =>
    (await folderAt(parentOf(path), true)).write(baseName(path), bytes)
  const create = async (path: string, bytes: Uint8Array) => {
    try {
      await write(path, bytes)
    } catch (error) {
      // a browser makes the file before its bytes land
      await remove(path, 'file').catch(() => {})
      throw error
    }
  }
  const read = async (path: string) =>
    (await folderAt(parentOf(path), false)).read(baseName(path), LIMITS.entry)
  // a folder gone meanwhile (or no folder now) has nothing left to remove; any other error
  // fails the save
  const remove = async (path: string, kind: 'file' | 'directory') => {
    const folder = await folderAt(parentOf(path), false).catch((error: unknown) => {
      if (LEFT.includes(errorName(error))) return undefined
      throw error
    })
    await folder?.remove(baseName(path), kind)
  }
  const files = { read, create, write, remove }
  await saving.writeAll(files, plan.writes, plan.made, plan.removals, plan.before, dir.name)
  // the save is whole by now: a folder another program has open stays
  for (const path of plan.emptied) await remove(path, 'directory').catch(() => {})
  const removed = [...plan.removals, ...plan.emptied]
  return { written: plan.writes.map((w) => w.path), removed, entries: plan.entries }
}

const utf8Length = (text: string) => new TextEncoder().encode(text).length

/** A package entry's path: `/`-separated names, none empty, `.`, `..` or a dot-name, none
 * with `\` or `:` (a Windows drive or stream), none longer than a volume holds. */
const safeEntry = (path: string) =>
  !/[\\:]/.test(path) &&
  utf8Length(path) <= PATH_BYTES &&
  path.split('/').every((name) => name !== '' && !isDotName(name) && utf8Length(name) <= NAME_BYTES)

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
 * fixed dates: the same entries give the same bytes. A `.gladaudio` stores every sound, WAV
 * included (docs/format/gladaudio.md, Media). */
export function packPackage(files: PackageFiles): Uint8Array {
  const zippable: Zippable = {}
  const allMedia = packageMimetype(files) === GLADAUDIO_MIMETYPE
  const stored = (name: string) =>
    LEADING.includes(name) || STORED.test(name) || (allMedia && name.startsWith('media/'))
  for (const [name, bytes] of sortedEntries(files))
    zippable[name] = [bytes, { level: stored(name) ? 0 : 6, mtime: MTIME }]
  return zipSync(zippable)
}

/**
 * The entries of a package's ZIP form, within the platform's limits (an audio project's own,
 * its stored sounds as views into `bytes`), folders left out; `select`: only the entries it
 * picks are kept (every entry is still checked).
 */
export function unpackPackage(
  bytes: Uint8Array,
  select?: (name: string, size: number) => boolean,
): PackageFiles {
  // an audio project's by the one reader of its ZIP form, the views back in the package's order
  if (storedMimetype(bytes) === GLADAUDIO_MIMETYPE) {
    const all = sortedEntries(unzipAudioPackage(bytes))
    if (!select) return all
    return new Map([...all].filter(([name, data]) => select(name, data.length)))
  }
  const entries = unzipCapped(bytes, LIMITS, select)
  return new Map(Object.entries(entries).filter(([name]) => !name.endsWith('/')))
}

/** The media type a package's `mimetype` entry names, if any. */
export function packageMimetype(files: PackageFiles): string | undefined {
  const entry = files.get('mimetype')
  return entry ? new TextDecoder().decode(entry).trim() : undefined
}

/**
 * The media type the folder's `mimetype` file names, if it has one. `refuse`: a `mimetype`
 * too large to be any package's is refused (not-a-package) rather than taken for none.
 */
export async function folderMimetype(
  dir: PackageDirectory,
  listed?: PackageEntry[],
  refuse = false,
): Promise<string | undefined> {
  const entries = listed ?? (await dir.list(LISTED))
  const entry = entries.find((e) => e.name === 'mimetype' && e.kind === 'file')
  if (!entry) return
  // a media type is a short line: a larger file is no package's, and is never read
  if ((entry.size ?? (await dir.size?.('mimetype')) ?? 0) > MIMETYPE_MAX) {
    if (refuse) throw notAPackage(dir.name)
    return
  }
  return new TextDecoder().decode(await dir.read('mimetype', MIMETYPE_MAX)).trim()
}

const MIMETYPE_MAX = 256

const refusedName = (operation: string, message: string, detail: string) =>
  new PlatformError(message, 'io-error', operation, { params: { detail } })

const caseTwins = (a: string, b: string, operation: string) =>
  refusedName(
    operation,
    `Two files differ only in letter case: "${a}" and "${b}". Rename one.`,
    `two files differ only in letter case: "${a}" and "${b}" — rename one`,
  )

const notPackageFile = (path: string, operation: string) =>
  refusedName(
    operation,
    `"${path}" is a link, a special file or has a name GladOffice can't read. Move it out of the folder.`,
    `"${path}" is a link, a special file or has a name GladOffice can't read — move it out of the folder`,
  )

const markedName = (path: string, operation: string) =>
  refusedName(
    operation,
    `A name starts with an invisible mark (U+FEFF): "${path}". Rename it.`,
    `a name that starts with an invisible mark (U+FEFF): "${path}" — rename it`,
  )

const separatorName = (path: string, operation: string) =>
  refusedName(
    operation,
    `A name reads as a path separator: "${path}". Rename it.`,
    `a name that reads as a path separator: "${path}" — rename it`,
  )

const notAPackage = (name: string) =>
  new PlatformError(`${name} is not a GladOffice document folder.`, 'not-a-package', 'Save file', {
    params: { name },
  })

/**
 * Where a folder save writes (docs/spec/gladdoc.md, Folder form): the picked folder when it
 * holds a package of this media type, or is empty and named like the file (`*.gladdoc`);
 * else a subfolder `name` in it, refused when one of that name in any letter case exists and
 * is neither empty nor such a package. A save never removes a file it did not write, nor
 * writes over a newer audio project (`assertWritableTarget`). Nobody picked a subfolder that
 * already holds such a package: `replace` is asked, and without a yes the save is cancelled.
 */
export async function prepareSaveFolder(
  picked: PackageDirectory,
  name: string,
  mimetype: string,
  replace?: (name: string) => Promise<boolean>,
): Promise<PackageDirectory> {
  const { dir, holdsPackage } = await saveFolder(picked, name, mimetype)
  await assertWritableTarget({ kind: 'folder', name: dir.name, dir })
  if (holdsPackage && !(await replace?.(dir.name))) throw new PlatformCancelledError('Save file')
  return dir
}

/** `holdsPackage`: the folder is not the one picked and holds a document already. */
async function saveFolder(
  picked: PackageDirectory,
  name: string,
  mimetype: string,
): Promise<{ dir: PackageDirectory; holdsPackage: boolean }> {
  const extension = /\.[^.]+$/.exec(name)?.[0].toLowerCase() ?? ''
  const empty = (listed: PackageEntry[]) => !listed.some((entry) => !isDotName(entry.name))
  // the folder picked is the user's, not a package: listed once, without the package limit
  const listed = await picked.list()
  if (
    (await folderMimetype(picked, listed)) === mimetype ||
    (picked.name.toLowerCase().endsWith(extension) && empty(listed))
  )
    return { dir: picked, holdsPackage: false }
  // the folder spelled exactly so; else a case-insensitive volume opens `report.gladdoc` for
  // `Report.gladdoc`: the one folded match, and several with none exact are refused
  const folded = listed.filter((entry) => fold(entry.name) === fold(name))
  const exact = folded.find((entry) => entry.name === name)
  if (!exact && folded.length > 1) throw notAPackage(name)
  const existing = exact ?? folded[0]
  if (existing && existing.kind !== 'directory') throw notAPackage(name)
  const dir = await picked.directory(existing?.name ?? name, !existing)
  // listed again, even when made just now: a sync client may have filled it meanwhile
  const inside = await dir.list(LISTED)
  const holdsPackage = !empty(inside)
  if (holdsPackage && (await folderMimetype(dir, inside)) !== mimetype) throw notAPackage(name)
  return { dir, holdsPackage }
}

/**
 * A folder dropped or picked to open: its entries when its `mimetype` names a package
 * GladOffice opens (`accept`), else the error the shell words. Only the entries the package
 * owns, as its format says (a note beside it is never the editor's, so a save never writes
 * it back); all of them when its format reads no package there (the reader says why).
 */
export async function openPackageFolder(
  dir: PackageDirectory,
  accept: readonly string[],
  work?: FolderWork,
  /** the last save into the folder was cut off, and the package read around it */
  onCutOff?: () => void,
): Promise<PackageFiles> {
  const mimetype = await folderMimetype(dir)
  if (!mimetype || !accept.includes(mimetype)) throw notAPackage(dir.name)
  const format = work ? work.format(mimetype) : await packageFormat(mimetype)
  if (!format) return readPackageFolder(dir)
  // listed once; the format reads only the text it needs, each file held to the package's
  // limit by its listed size before it is read; a file it does not own is never read
  const limits = limitsOf(mimetype)
  const { listed, readListed, sizeOf } = await listFolder(dir, 'Open file')
  const size = async (path: string) => {
    const found = listed.get(path)
    return found && sizeOf(path, found)
  }
  const sized = async (path: string) => {
    const bytes = (await size(path)) ?? 0
    if (bytes > limits.entry) throw tooLarge(path, limits)
    return bytes
  }
  // each file read once: a save that ends meanwhile never shows one opening two manifests
  const had: PackageFiles = new Map()
  const read = async (path: string) => {
    await sized(path)
    return had.get(path) ?? had.set(path, await readListed(path, limits.entry)).get(path)!
  }
  const listing = { names: [...listed.keys()], read, size }
  const cut = await saving.stoppedSave(listing.names, read, true)
  let owned: ReadonlySet<string> | null
  try {
    owned = await saving.listedDespite(cut, format, listing)
  } catch (error) {
    // over its limits by the listed sizes: refused from the listing, nothing more read
    if (error instanceof PackageOverLimits) throw tooLarge(error.path || dir.name, limits)
    throw error
  }
  // no package its reader reads: read as it is, for the reader to say why
  if (!owned) return readPackageFolder(dir)
  const paths = listing.names.filter((path) => path === 'mimetype' || owned.has(path))
  if (entryCount(paths) > limits.count) throw tooLarge(dir.name, limits)
  let total = 0
  for (const path of paths)
    if ((total += await sized(path)) > limits.total) throw tooLarge(path, limits)
  const files: PackageFiles = new Map()
  for (const path of paths) files.set(path, await read(path))
  if (cut.note) onCutOff?.()
  return sortedEntries(files)
}

/** The packages whose folder form opens (docs/spec/gladdoc.md, Folder form). */
const FOLDER_PACKAGES = [GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE, GLAD_MIMETYPE, GLADAUDIO_MIMETYPE]

/** The CRLF text entries of each folder handle as it was last read or written. */
const lineEndsRead = new WeakMap<object, Set<string>>()

/** A package folder's handle read as the package's ZIP bytes and media type (the platform). */
export async function readFolderHandle(
  handle: DirectoryHandleLike,
  dir = fsaDirectory(handle),
): Promise<{ bytes: Uint8Array; mimeType: string; cutOff: boolean }> {
  const work = await folderWork()
  let cutOff = false
  const files = await openPackageFolder(dir, FOLDER_PACKAGES, work, () => (cutOff = true))
  lineEndsRead.set(handle, crlfEntries(files))
  const mimeType = packageMimetype(files)!
  if (!work) return { bytes: packPackage(files), mimeType, cutOff }
  // the entries went with a worker that failed: read again
  const again = async () => packPackage(await openPackageFolder(dir, FOLDER_PACKAGES))
  return { bytes: await work.pack(files).catch(again), mimeType, cutOff }
}

/** The package's ZIP bytes written into a folder's handle, only the changed entries, each
 * text entry with the line ends the folder was read with; `check` may refuse the folder. */
export async function writeFolderHandle(
  handle: DirectoryHandleLike,
  bytes: Uint8Array,
  check?: () => Promise<((paths: string[]) => Promise<void>) | void>,
): Promise<PackageFiles> {
  const dir = fsaDirectory(handle)
  // an audio project's sounds are only views of `bytes`: nothing to gain off the page
  const work = storedMimetype(bytes) === GLADAUDIO_MIMETYPE ? undefined : await folderWork()
  const files = (await work?.unpack(bytes).catch(() => undefined)) ?? unpackPackage(bytes)
  // the folder as it is now, which another program may have changed since it opened
  const look = (await check?.()) || undefined
  await assertWritableTarget({ kind: 'folder', name: dir.name, dir })
  const format = work?.format(packageMimetype(files) ?? '')
  const { entries } = await writePackageFolder(dir, files, lineEndsRead.get(handle), format, look)
  lineEndsRead.set(handle, crlfEntries(entries))
  return entries
}

/** Where a folder Save As of `name` writes, in the folder the user picked (`prepareSaveFolder`). */
export async function saveFolderHandle(
  picked: DirectoryHandleLike,
  name: string,
  bytes: Uint8Array,
  replace?: (name: string) => Promise<boolean>,
): Promise<DirectoryHandleLike> {
  const mimetype = packageMimetype(unpackPackage(bytes, (path) => path === 'mimetype')) ?? ''
  return (await prepareSaveFolder(fsaDirectory(picked), name, mimetype, replace)).handle!
}
