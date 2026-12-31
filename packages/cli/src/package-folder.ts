// SPDX-License-Identifier: Apache-2.0
/**
 * The unpacked folder form of a package (docs/spec/gladdoc.md, Conventions shared with
 * `.glad`): the folder holds exactly the entries of the ZIP. Reading gives the entries;
 * writing writes only changed files and removes entries the new package no longer has,
 * never a dot-file or dot-folder (`.git`, an editor's own files). Also what `.gladdoc` and
 * `.gladsheet` share in the CLI: the form of an output, reading and writing either form, and
 * the wording of a codec's typed error.
 */
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
} from 'node:fs'
import { basename, dirname, extname, join, sep } from 'node:path'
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
} from '@gladoffice/platform/package-entries'
import {
  isLeftover,
  listedDespite,
  isStagedCopy,
  leftCopies,
  SAVE_NOTE,
  stoppedSave,
  writeAll,
  writeOrder,
} from '@gladoffice/platform/folder-writes'
import type { FolderFiles, FolderWrite } from '@gladoffice/platform/folder-writes'
import {
  assertSameKind,
  isFolderJunk,
  keepLineEnds,
  packageMimetype,
  TEXT_ENTRY,
  writeAudioFolder,
} from '@gladoffice/platform/package-folder'
import { isChangedOnDisk } from '@gladoffice/platform/errors'
import { GLAD_MIMETYPE, GLADAUDIO_MIMETYPE } from '@gladoffice/platform/zip-head'
import { DEFAULT_ZIP_LIMITS, type ZipLimits } from '@gladoffice/zip-gate'
import { assertNotOpen, scopeEnv, warnSaveCutOff } from './open-files'
import { assertAllowed, readInput, realizedPath, writeChecked, writeOutput } from './fs'
import { nodeDirectory } from './node-directory'
import { assertFolderUnchanged, CHANGED, noteRead, stale } from './read-files'
import { CliError, EXIT } from './result'
import { assertWritable } from './write-guard'
import type { PackageForm } from './sniff'

/** A package's entries by their `/`-separated path. */
type PackageEntries = Map<string, Uint8Array>

/** A `.glad` package's limits (the platform's one table, `FOLDER_LIMITS`; docs/spec/quality.md). */
export const GLAD_LIMITS: ZipLimits = FOLDER_LIMITS[GLAD_MIMETYPE]!

const hidden = (name: string) => name.startsWith('.')
/** a name the folder reader skips and a save never removes: a dot-file, a system file */
const skipped = (name: string) => hidden(name) || isFolderJunk(name)

/**
 * A safe relative entry path: no empty, dot, `..` or absolute segment, no `\` or `:` (so no
 * drive or UNC prefix either), a part at most 255 UTF-8 bytes and the path at most 1,024.
 */
function assertEntryPath(name: string): void {
  const parts = name.split('/')
  if (
    !name ||
    /[\\:]/.test(name) ||
    Buffer.byteLength(name) > 1024 ||
    parts.some((p) => !p || p === '.' || p === '..' || hidden(p) || Buffer.byteLength(p) > 255)
  )
    throw new CliError(EXIT.conversion, `unsafe package entry name: ${name}`, undefined, {
      reason: 'invalid_file',
    })
}

const notPackage = (dir: string, what: string) =>
  new CliError(EXIT.conversion, `${dir}: ${what}, not a package folder`, undefined, {
    reason: 'invalid_file',
  })

/**
 * A folder listed once: its regular files (the package's entries), every other entry by kind
 * (`other`: a link, a FIFO, a device, never read, written or removed), and the folders that
 * hold a dot-entry or an `other` at any depth, which a save never removes.
 */
interface Listing {
  files: string[]
  kinds: Map<string, 'file' | 'directory' | 'other'>
  keeps: Set<string>
  /** each file as it was read: a write checks it is still that file */
  stamps: Map<string, Stamp>
  /** every entry for the name rule (`classifyListing`) */
  names: ListedName[]
  /** copies a save that was cut short left (`isStagedCopy`) */
  staged: string[]
}

const emptyListing = (): Listing => ({
  files: [],
  kinds: new Map(),
  keeps: new Set(),
  stamps: new Map(),
  names: [],
  staged: [],
})

/** a name's bytes as UTF-8, or undefined when they are not UTF-8; a leading U+FEFF is part of
 * the name (`ignoreBOM`), never stripped */
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const nameOf = (bytes: Buffer): string | undefined => {
  try {
    return utf8.decode(bytes)
  } catch {
    return undefined
  }
}

/** The name rule over a listing and the names a save writes (`classifyListing`): refused. */
function assertNames(dir: string, listing: Listing, incoming: Iterable<string> = []) {
  // (a save's names among themselves: one that folds like a listed name is the writer's
  // "save under another name", `place`)
  const problem = classifyListing(listing.names) ?? classifyListing(namesOf(incoming))
  if (problem?.reason === 'other')
    throw notPackage(
      dir,
      `${problem.path} is a link, a special file or has a name GladOffice can't read — move it out of the folder`,
    )
  if (problem?.reason === 'bom')
    throw notPackage(
      dir,
      `a name that starts with an invisible mark (U+FEFF): ${problem.path} — rename it`,
    )
  if (problem?.reason === 'separator')
    throw notPackage(dir, `a name that reads as a path separator: ${problem.path} — rename it`)
  if (problem?.reason === 'twins')
    throw notPackage(
      dir,
      `two files differ only in letter case: ${problem.twin} and ${problem.path} — rename one`,
    )
}

/** A file as read: its device, inode, size and modification time. */
interface Stamp {
  dev: number
  ino: number
  size: number
  mtimeMs: number
}

/** List `dir` into `found`; whether it holds a dot-entry or an `other`. */
function walk(dir: string, prefix: string, found: Listing, maxParts: number): boolean {
  let keeps = false
  // names as bytes: one that is not UTF-8 is an `other`, like a link, which the name rule
  // refuses; a real U+FFFD in a UTF-8 name is a name like any other
  for (const entry of readdirSync(dir, { withFileTypes: true, encoding: 'buffer' })) {
    const name = nameOf(entry.name)
    const shown = name ?? entry.name.toString('utf-8')
    const rel = prefix ? `${prefix}/${shown}` : shown
    if (entry.isFile() && isStagedCopy(shown)) {
      found.staged.push(rel)
      continue
    }
    // a dot-entry or a system file is never read, written or removed
    if (skipped(shown)) {
      keeps = true
      continue
    }
    if (name !== undefined && entry.isDirectory()) {
      found.kinds.set(rel, 'directory')
      found.names.push({ path: rel, kind: 'directory' })
      if (walk(join(dir, name), rel, found, maxParts)) {
        found.keeps.add(rel)
        keeps = true
      }
    } else if (name !== undefined && entry.isFile()) {
      found.kinds.set(rel, 'file')
      found.names.push({ path: rel, kind: 'file' })
      found.files.push(rel)
    } else {
      // a link, a FIFO, a device, a name that is not UTF-8: refused by the name rule
      found.kinds.set(rel, 'other')
      found.names.push({ path: rel, kind: 'other' })
      keeps = true
    }
    // folders count too: a tree of empty folders is refused while it is listed
    if (found.names.length > maxParts)
      throw notPackage(dir, `more than ${maxParts} files and folders`)
  }
  return keeps
}

/**
 * Opened without following a link at the last step and without waiting (a FIFO put in a
 * file's place would block the open until a writer came); 0 where the system has no such flag.
 */
const READ_FLAGS =
  fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0)

const changed = (path: string) =>
  new CliError(EXIT.file, `${path} changed while it was read`, undefined, {
    reason: 'invalid_file',
  })

/**
 * Refuse `path` unless the folder that holds it (its nearest folder that exists, before one is
 * made) is still inside the package's real `root`.
 */
function assertInside(root: string, path: string): void {
  let folder = dirname(path)
  while (!existsSync(folder) && dirname(folder) !== folder) folder = dirname(folder)
  const parent = realpathSync(folder)
  if (parent !== root && !parent.startsWith(root + sep))
    throw new CliError(EXIT.file, `${path} is outside the package folder`, undefined, {
      reason: 'invalid_file',
    })
}

/**
 * One file of the package, read through one descriptor: only a regular file is opened, a link
 * at its name is not followed, its folder must still be inside the package once it is open (a
 * folder swapped for a link after the walk is refused), no more than `cap` bytes are read, and
 * a file whose size changes while it is read is refused rather than cut.
 */
function readEntry(root: string, path: string, cap: number): { data: Uint8Array; stamp: Stamp } {
  if (!lstatSync(path).isFile()) throw changed(path)
  const fd = openSync(path, READ_FLAGS)
  try {
    const opened = fstatSync(fd)
    assertInside(root, path)
    const now = lstatSync(path)
    if (!opened.isFile() || now.ino !== opened.ino || now.dev !== opened.dev) throw changed(path)
    const buf = Buffer.alloc(Math.min(opened.size, cap) + 1)
    let got = 0
    for (let n; got < buf.length && (n = readSync(fd, buf, got, buf.length - got, got));) got += n
    if (got > cap) throw notPackage(root, `${path} grew past the ${cap} bytes left for it`)
    if (got !== opened.size) throw changed(path)
    const { dev, ino, size, mtimeMs } = opened
    const data = new Uint8Array(buf.buffer, buf.byteOffset, got)
    noteRead(path, data)
    return {
      data,
      stamp: { dev, ino, size, mtimeMs },
    }
  } finally {
    closeSync(fd)
  }
}

/**
 * The entries a package folder's previous document owns, as its `format` says, read lazily:
 * the folder listed and held to `limits` first, then only the text the format asks for and
 * the owned files read; a file it does not own (a note, an unreadable backup) is never read.
 * Undefined when the format reads no package there.
 */
export async function readOwnedFolder(
  dir: string,
  format: PackageFormat,
  limits: FolderLimits = DEFAULT_ZIP_LIMITS,
  options: { unreadMedia?: boolean } = {},
): Promise<PackageEntries | undefined> {
  const root = realpathSync(dir)
  // listed, nothing read; only the files the format reads or owns are held to the limits (an
  // oversized backup beside the package is not its), by their listed sizes before any read
  const listing = listStamps(root, limits)
  const read = listedReader(root, listing, limits)
  const stopped = await stoppedSave(listing.files, read, true)
  let owned: ReadonlySet<string> | null
  try {
    owned = await listedDespite(stopped, format, formatListing(listing, read))
  } catch (error) {
    // over its limits by the listed sizes: refused from the listing, nothing more read
    if (error instanceof PackageOverLimits) throw notPackage(root, error.message)
    throw error
  }
  if (!owned) return undefined
  const names = [...listing.files].filter((name) => owned.has(name)).sort()
  assertSizes(root, listing, names, limits)
  const entries: PackageEntries = new Map()
  // `unreadMedia`: a medium is there by name, its bytes unread (a previous version's ids need
  // only its text; a save never reads a medium: its name is its hash)
  for (const name of names)
    entries.set(name, options.unreadMedia && MEDIA.test(name) ? new Uint8Array() : await read(name))
  cutLeft.set(entries, stopped.unlisted)
  if (stopped.note && !options.unreadMedia) warnSaveCutOff(root)
  return entries
}

/** Reads a listed file as the listing found it, and a save's note, a dot-file no listing holds. */
const listedReader =
  (root: string, listing: Listing, limits: FolderLimits) => async (name: string) => {
    if (name !== SAVE_NOTE) assertSizes(root, listing, [name], limits)
    const { data, stamp } = readEntry(root, join(root, ...name.split('/')), limits.maxPartBytes)
    if (name !== SAVE_NOTE && !sameStamp(stamp, listing.stamps.get(name))) throw changed(name)
    return data
  }

/** what a cut-off save left beside the entries read, which their manifest does not list */
const cutLeft = new WeakMap<PackageEntries, ReadonlySet<string>>()

const MEDIA = /^media\//

/**
 * `entries` with every other file of the folder at `dir` by name, empty and never read: what a
 * check needs to warn about a note beside the package (`unknown-entry` goes by name alone).
 * Never a medium: a checker hashes a medium's bytes, so an unused picture beside the package
 * is neither hashed nor warned about.
 */
export function withUnreadNames(dir: string, entries: PackageEntries): PackageEntries {
  const all = new Map(entries)
  for (const name of listStamps(realpathSync(dir)).files)
    if (!all.has(name) && !MEDIA.test(name) && !cutLeft.get(entries)?.has(name))
      all.set(name, new Uint8Array())
  return all
}

/**
 * A package folder given as input: the entries its document owns (`readOwnedFolder`: a note
 * or backup beside it, readable or not, oversized or not, is never read), or, when its format
 * reads no package there, every file, for the reader to say why.
 */
export async function readFolderInput(
  dir: string,
  format: PackageFormat,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Promise<PackageEntries> {
  return (await readOwnedFolder(dir, format, limits)) ?? readPackageFolder(dir, limits)
}

/**
 * The entries of a package folder, sorted by path. Its files are held to the limits of the
 * package's ZIP form (`limits`, the size on disk) before any is read, so an unrelated backup
 * left in the folder is refused rather than read whole.
 */
export function readPackageFolder(
  dir: string,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): PackageEntries {
  return readListed(dir, limits, realpathSync(dir)).entries
}

/**
 * A package folder listed once, nothing read: each file's size and identity from its metadata
 * (`stamps`), held to `limits` (a file, the bytes in all, the entries) before any is read.
 */
function listFolder(dir: string, limits: ZipLimits): Listing {
  const listing = emptyListing()
  walk(dir, '', listing, limits.maxParts)
  assertNames(dir, listing)
  stampAll(dir, listing)
  assertSizes(dir, listing, listing.files, limits)
  return listing
}

/** How many files and folders a listing walks at most, the package's and others': a bound
 * against a folder that never ends, not a package limit (only the package's own count). A
 * save never leaves a folder over it (`writePackageFolder`). */
const LISTED_MAX = 100_000

/** A package's limits, and the walk's bound (`LISTED_MAX`; lower only in tests). */
type FolderLimits = ZipLimits & { maxListed?: number }

/** A folder listed once, each file's identity and size from its metadata, nothing read. */
function listStamps(dir: string, limits?: FolderLimits, incoming?: Iterable<string>): Listing {
  const listing = emptyListing()
  walk(dir, '', listing, limits?.maxListed ?? LISTED_MAX)
  // the name rule, over what a save writes too, before anything is read or written
  assertNames(dir, listing, incoming)
  stampAll(dir, listing)
  return listing
}

function stampAll(dir: string, listing: Listing) {
  for (const name of listing.files) {
    const { dev, ino, size, mtimeMs } = lstatSync(join(dir, ...name.split('/')))
    listing.stamps.set(name, { dev, ino, size, mtimeMs })
  }
}

/** A listing's files as a format sees them: names, sizes, and a reader of one. */
const formatListing = (
  listing: Listing,
  read: (name: string) => Promise<Uint8Array>,
  names: readonly string[] = listing.files,
  given?: ReadonlyMap<string, Uint8Array>,
) => ({
  names,
  read: async (name: string) => given?.get(name) ?? read(name),
  size: (name: string) => given?.get(name)?.byteLength ?? listing.stamps.get(name)?.size,
})

/** `names` held to `limits` by their listed sizes: the files, a file, and the bytes in all. */
function assertSizes(dir: string, listing: Listing, names: readonly string[], limits: ZipLimits) {
  if (entryCount(names) > limits.maxParts)
    throw notPackage(dir, `more than ${limits.maxParts} files and folders`)
  let total = 0
  for (const name of names) {
    const size = listing.stamps.get(name)?.size ?? 0
    total += size
    if (size > limits.maxPartBytes)
      throw notPackage(dir, `${name} is ${size} bytes (limit ${limits.maxPartBytes} a file)`)
    if (total > limits.maxTotalBytes)
      throw notPackage(dir, `its files are over ${limits.maxTotalBytes} bytes in all`)
  }
}

const sameStamp = (a: Stamp | undefined, b: Stamp | undefined) =>
  !!a && !!b && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs

/**
 * The entries of a package folder and the listing they were read from; `root` is the folder's
 * real path, resolved before the listing, that every file read must still be inside.
 */
function readListed(
  dir: string,
  limits: ZipLimits,
  root: string,
): { entries: PackageEntries; listing: Listing } {
  const listing = listFolder(dir, limits)
  // the checks of the listing hold for what is read: one descriptor per file, inside the package
  const entries: PackageEntries = new Map()
  let left = limits.maxTotalBytes
  for (const name of [...listing.files].sort()) {
    const { data, stamp } = readEntry(
      root,
      join(dir, ...name.split('/')),
      Math.min(limits.maxPartBytes, left),
    )
    left -= data.byteLength
    entries.set(name, data)
    listing.stamps.set(name, stamp)
  }
  return { entries, listing }
}

/**
 * Refuse to write `name` when the package folder `dir` itself, a folder on its way inside it,
 * or the file itself, is a link: the write would land outside the package and past
 * GLADOFFICE_ALLOWED_ROOTS, which were checked for `dir` alone.
 */
function assertNoLink(dir: string, name: string): void {
  let path = dir
  for (const part of ['', ...name.split('/')]) {
    path = part ? join(path, part) : path
    // nothing there yet: nor below it
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) return
    if (stat.isSymbolicLink())
      throw new CliError(
        EXIT.file,
        `${path} is a link: the package is not written through it`,
        undefined,
        {
          reason: 'invalid_file',
        },
      )
    // a plain file on the way: nothing below it (the plan clears it before writing)
    if (!stat.isDirectory()) return
  }
}

/**
 * Remove `dir` and its parents up to `root` while they are empty: never recursive. A folder
 * that is not empty is left without an error, never tried. One that is empty but cannot be
 * removed stays, named on stderr: every file is saved by then.
 */
function pruneEmpty(folders: Iterable<string>, root: string): void {
  const stays = (folder: string, error: unknown, what: string) => {
    const code = (error as NodeJS.ErrnoException).code ?? 'error'
    process.stderr.write(
      `gladoffice: ${folder}: the folder the save emptied could not be ${what} (${code}); it stays\n`,
    )
  }
  const inside = (dir: string) => dir.length > root.length && dir.startsWith(root + sep)
  // each folder looked at once, deepest first, after everything below it was
  const pending = new Set([...folders].filter(inside))
  while (pending.size) {
    const dir = [...pending].reduce((a, b) => (b.length > a.length ? b : a))
    pending.delete(dir)
    // only a folder seen empty is removed: one that is not (the plan kept it, or something
    // appeared in it) is left alone, whatever its parent's permissions
    let left: string[]
    try {
      left = readdirSync(dir)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      stays(dir, error, 'listed')
      continue
    }
    if (left.length) continue
    try {
      rmdirSync(dir)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOTEMPTY' && code !== 'EEXIST' && code !== 'ENOENT')
        stays(dir, error, 'removed')
      continue
    }
    if (inside(dirname(dir))) pending.add(dirname(dir))
  }
}

/** A name folded as a case-insensitive or normalising volume may see it (`foldName`, the
 * platform's): names that fold equal are one file there. */
const fold = foldName

const conflict = (path: string, why: string) =>
  new CliError(EXIT.file, `${path}: ${why}; the package is not written`, undefined, {
    reason: 'invalid_file',
  })

/** A save this folder cannot take in place (a file↔folder change, a rename by case alone). */
const anotherName = (path: string, why: string) =>
  new CliError(EXIT.file, `${path}: ${why}; save under another name`, undefined, {
    reason: 'output_exists',
    suggestion: 'save under another name (a new folder), then remove the old one',
  })

/**
 * Add the parent folders of `path` to `into`, nearest first, stopping at one already there
 * (its own parents are too): files sharing a deep folder add it once, not once each.
 */
function addParents(path: string, into: Set<string>): void {
  for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) {
    const folder = path.slice(0, at)
    if (into.has(folder)) return
    into.add(folder)
  }
}

/**
 * The folder's entries as a save leaves them, counted as a listing walks them (`walk`): the
 * listing less the removed files and the folders they leave empty (as `pruneEmpty` takes them
 * off: no entry left, no dot-file or link kept), plus the written files and their new folders.
 */
function finalListing(
  listing: Listing,
  removals: readonly string[],
  added: Iterable<string>,
): Set<string> {
  const final = new Set(listing.kinds.keys())
  for (const name of removals) final.delete(name)
  for (const name of added) {
    final.add(name)
    addParents(name, final)
  }
  const parent = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 0))
  const children = new Map<string, number>()
  for (const path of final) children.set(parent(path), (children.get(parent(path)) ?? 0) + 1)
  for (const name of removals)
    for (let folder = parent(name); folder; folder = parent(folder)) {
      if (!final.has(folder) || children.get(folder) || listing.keeps.has(folder)) break
      final.delete(folder)
      children.set(parent(folder), children.get(parent(folder))! - 1)
    }
  return final
}

/**
 * Write `entries` as the folder `dir`, with the rules of docs/spec/gladdoc.md (the CLI's
 * folder write): plan, then write. The folder's real path is resolved once and every step
 * goes under it. GladOffice owns `mimetype`, the manifest and what the package's `format`
 * says the previous manifest lists, read lazily (a medium never); nothing when there is none.
 * The plan lists the folder once and refuses,
 * before anything is written, a bad name, two entries (or folders) that fold equal, an entry
 * that is a file and a folder of others at once, a link on an entry's way, a file↔folder
 * change, a name that folds equal to a different existing one (a case-only or
 * normalisation-only rename included), a file not owned where a file goes, and a folder its
 * reader could not open again (count, a part's bytes as written, a kept file's, the total,
 * then the format's structural check). Then a new or
 * changed file is replaced atomically (`mimetype` first, the manifest last), and after every
 * write the owned files the package no longer has are removed, and
 * their folders only when left empty. Dot-entries and system files stay. Refused while a
 * GladOffice tab has the folder open, over an audio project of a newer version, and over a
 * package of another kind. An audio project goes, after the same checks of its names and
 * its folder, through the platform's writer, as the app's: only what GladOffice owns is
 * written or removed (docs/format/gladaudio.md, The package).
 * Returns the paths written and removed.
 */
export async function writePackageFolder(
  dir: string,
  entries: PackageEntries,
  limits: FolderLimits = DEFAULT_ZIP_LIMITS,
  format?: PackageFormat,
): Promise<{ written: string[]; removed: string[] }> {
  // the entries: safe names, no two files or folders that fold equal, none both a file and a
  // folder of others
  const byFold = new Map<string, string>()
  const claim = (name: string) => {
    const other = byFold.get(fold(name))
    if (other !== undefined && other !== name)
      throw conflict(name, `differs from ${other} only in letter case or normalisation`)
    byFold.set(fold(name), name)
  }
  for (const name of entries.keys()) {
    assertEntryPath(name)
    claim(name)
  }
  const folders = new Set<string>()
  for (const name of entries.keys()) addParents(name, folders)
  for (const folder of folders) {
    if (entries.has(folder)) throw conflict(folder, 'both a file and a folder of other entries')
    claim(folder)
  }
  // the package root, resolved once and checked against the allowed roots: mkdir and every
  // read, write and removal below go under that path, never the one given
  const real = realizedPath(dir)
  assertAllowed(real, scopeEnv(), 'write')
  await assertNotOpen(real)
  if (existsSync(real) && !lstatSync(real).isDirectory())
    throw new CliError(EXIT.file, `not a folder: ${dir}`, undefined, {
      reason: 'output_exists',
      suggestion: 'write the ZIP form to a file, or choose a folder path',
    })
  // never over an audio project of a newer version (write-guard.ts)
  await assertWritable(real)
  // never a package of another kind into it: what one kind removes is another kind's
  if (existsSync(real))
    await assertSameKind(nodeDirectory(real), entries).catch((error: unknown) => {
      if ((error as { code?: unknown } | null)?.code !== 'other-kind') throw error
      throw new CliError(EXIT.file, (error as Error).message, undefined, {
        reason: 'output_exists',
        suggestion: 'write to another folder',
      })
    })
  mkdirSync(real, { recursive: true })
  const root = real
  const at = (rel: string) => join(root, ...rel.split('/'))
  for (const name of entries.keys()) assertNoLink(root, name)
  // an audio project's: only what GladOffice owns (the platform's writer, as the app's),
  // under the folder's real path; each write and removal checked for a link as it happens
  if (packageMimetype(entries) === GLADAUDIO_MIMETYPE) {
    assertFolderUnchanged(root)
    const { written, removed } = await writeAudioFolder(nodeDirectory(root, writeOutput), entries)
    return { written, removed }
  }
  // the plan: the folder listed once, its sizes checked before anything is read; a file is
  // read only when the format asks for its text or a write over it compares, never retained,
  // and only while it is still the file the listing found
  const listing = listStamps(root, limits, entries.keys())
  const read = listedReader(root, listing, limits)
  assertNoLink(root, SAVE_NOTE)
  const stopped = await stoppedSave(listing.files, read)
  const { left, note, wait } = stopped
  let listed: ReadonlySet<string> | null = null
  try {
    if (format) listed = await listedDespite(stopped, format, formatListing(listing, read))
  } catch (error) {
    // over its limits by the listed sizes: it owns nothing (below)
    if (!(error instanceof PackageOverLimits)) throw error
  }
  // a previous package whose own files are over its limits by their listed sizes is none its
  // reader opens: it owns nothing, so nothing of it is written over or removed
  if (listed) {
    const owned = listed
    try {
      assertSizes(
        root,
        listing,
        listing.files.filter((name) => owned.has(name)),
        limits,
      )
    } catch {
      listed = null
    }
  }
  const owns = (name: string) => left.has(name) || !!listed?.has(name)
  // the folder as listed, by folded name
  const named = new Map<string, string[]>()
  for (const path of listing.kinds.keys())
    named.set(fold(path), [...(named.get(fold(path)) ?? []), path])
  /** What is at `path` now; refused when another existing name folds equal to it. */
  const place = (path: string, entry: string) => {
    const other = named.get(fold(path))?.find((p) => p !== path)
    if (other !== undefined)
      throw anotherName(entry, `${other} and ${path} differ only in letter case or normalisation`)
    return listing.kinds.get(path)
  }

  // each folder of the package, once
  for (const folder of folders) {
    const kind = place(folder, folder)
    if (kind === 'file') throw anotherName(folder, 'the file would become a folder')
    if (kind === 'other') throw conflict(folder, 'a link or special file is in its place')
  }
  const writes: FolderWrite[] = []
  // every file of the folder as it will be, by its size then
  const sizes = new Map<string, number>()
  for (const name of writeOrder(entries.keys())) {
    const kind = place(name, name)
    if (kind === 'directory')
      throw anotherName(
        name,
        listing.keeps.has(name)
          ? 'a folder holding dot-files or links would become a file'
          : 'a folder would become a file',
      )
    if (kind === 'other') throw conflict(name, 'a link or special file is in its place')
    const given = entries.get(name)!
    const there = listing.stamps.get(name)
    // a file the previous manifest does not list is never written over nor made the
    // package's, even with the same bytes, but for what a stopped save left
    if (there && !owns(name) && !(await isLeftover(name, there.size, given, () => read(name))))
      throw anotherName(
        name,
        `a file the folder's previous manifest does not list is in its place${wait}`,
      )
    // a medium is named by its bytes' hash: the same name at the same listed size holds the
    // same bytes, never read; at another size it is written again (a damaged one repaired);
    // a text file a checkout gave CRLF line ends keeps them, and is not written for them
    // alone; any other file is compared only at its own size
    let out: Uint8Array | undefined = given
    if (there && GLAD_MEDIA.test(name)) out = there.size === given.byteLength ? undefined : given
    else if (there && (TEXT_ENTRY.test(name) || there.size === given.byteLength))
      out = keepLineEnds(name, await read(name), given)
    const size = out ? out.byteLength : (there?.size ?? given.byteLength)
    if (size > limits.maxPartBytes)
      throw notPackage(root, `${name} would be ${size} bytes (limit ${limits.maxPartBytes} a file)`)
    sizes.set(name, size)
    if (out) writes.push({ path: name, bytes: out, fresh: !there })
  }
  // removals: the owned files the package no longer has
  const removals = listing.files.filter((name) => !entries.has(name) && owns(name)).sort()
  // the package as it will be, within the limits its reader opens it with; a file beside it
  // that it does not own stays, unread and never held to them (its reader leaves it out)
  let total = 0
  for (const size of sizes.values()) total += size
  if (total > limits.maxTotalBytes)
    throw notPackage(root, `its files would be over ${limits.maxTotalBytes} bytes in all`)
  const others = listing.files.filter((name) => !entries.has(name) && !owns(name))
  // the package's files and their folders only: a file beside it is not its reader's
  if (entryCount(sizes.keys()) > limits.maxParts)
    throw notPackage(
      root,
      `the saved package would hold more than ${limits.maxParts} files and folders`,
    )
  // and the folder as the save leaves it, everything in it, still within what a listing walks
  const visible = finalListing(listing, removals, sizes.keys()).size
  const maxListed = limits.maxListed ?? LISTED_MAX
  if (visible > maxListed)
    throw notPackage(root, `the folder would hold more than ${maxListed} files and folders`)
  // and opened by the format's structural check, over the text its reader reads
  const reason = await format?.refuses(
    formatListing(listing, read, [...sizes.keys(), ...others], entries),
  )
  if (reason)
    throw notPackage(root, `its reader would refuse it as the save leaves it (${reason})${wait}`)

  // the last look before the writes: past it, another program changing the folder is out of
  // scope (docs/spec/gladdoc.md, Known limits)
  assertFolderUnchanged(root)
  // a text removed and put back again is a new file: it keeps the permissions it had
  const modes = new Map<string, number>()
  const files: FolderFiles = {
    read,
    create: async (name, bytes) => {
      mkdirSync(dirname(at(name)), { recursive: true })
      // a new file is created exclusively: a name the walk skips (desktop.ini) or an NTFS
      // short name of another file may already be there
      writeOutput(at(name), bytes, () =>
        anotherName(name, 'a file the folder listing did not show is in its place'),
      )
    },
    write: async (name, bytes) => {
      writeOutput(at(name), bytes)
      const mode = modes.get(name)
      if (mode !== undefined) chmodSync(at(name), mode)
    },
    // a folder that is not empty, or gone, is left: the failure stays quiet
    remove: async (name, kind) => {
      if (kind === 'directory') return rmdirSync(at(name))
      const mode = lstatSync(at(name), { throwIfNoEntry: false })?.mode
      rmSync(at(name), { force: true })
      if (mode !== undefined) modes.set(name, mode & 0o7777)
    },
  }
  await writeAll(
    files,
    writes,
    [...folders].filter((f) => !listing.kinds.has(f)).sort((x, y) => x.length - y.length),
    removals,
    {
      note,
      hidden: [...stopped.unlisted].filter((name) => !listed?.has(name)),
      staged: wait ? [] : leftCopies(listing.staged, [...entries.keys(), ...(listed ?? [])]),
    },
    basename(root),
  ).catch((error: unknown) => {
    throw isChangedOnDisk(error) ? stale(root, CHANGED) : error
  })
  // then each folder a removal touched, once, deepest first, only when left empty
  pruneEmpty(new Set(removals.map((name) => dirname(at(name)))), root)
  return { written: writes.map((w) => w.path), removed: removals }
}

export { readOnlyPackage } from './write-guard'

/** Whether an output path names a package of this extension (`.gladdoc`, `.gladsheet`). */
export const isPackagePath = (path: string, ext: string) =>
  extname(path.replace(/[\\/]+$/, '')).toLowerCase() === ext

/**
 * The form a package output takes: a folder when asked (`--folder`), when the path as given
 * (`spec`) ends in a separator or the resolved path `abs` already is a folder; else the ZIP
 * form.
 */
export function outputForm(spec: string, abs: string, folder = false): PackageForm {
  if (folder || /[\\/]$/.test(spec)) return 'folder'
  return existsSync(abs) && statSync(abs).isDirectory() ? 'folder' : 'zip'
}

/** The entries of a package at `abs` in `form`; `unpack` reads the ZIP form. */
export function readPackage(
  abs: string,
  form: PackageForm,
  unpack: (zip: Uint8Array) => PackageEntries,
): PackageEntries {
  return form === 'folder' ? readPackageFolder(abs) : unpack(readInput(abs))
}

/** Write `entries` at `abs` in `form` (`pack` makes the ZIP); what was written, for the result. */
export async function writePackage(
  abs: string,
  entries: PackageEntries,
  form: PackageForm,
  pack: (entries: PackageEntries) => Uint8Array,
  /** the format's ownership rule; an audio project's folder writer has its own (none here) */
  format?: PackageFormat,
): Promise<Record<string, unknown>> {
  if (form === 'zip') {
    await writeChecked(abs, pack(entries))
    return { form: 'zip', entries: entries.size }
  }
  const { written, removed } = await writePackageFolder(abs, entries, undefined, format)
  return { form: 'folder', entries: entries.size, written, removed }
}

/** A codec's typed error (GladdocError, GladsheetError): its code, entry, line and sentence. */
interface CodecError {
  code: string
  path?: string
  line?: number
  detail: string
}

/**
 * A codec's typed error worded with its file and line: `<file> is not a valid .<ext>
 * (<entry>:<line>): <detail>`, the command that lists every problem as the next step.
 */
export function packageError(err: CodecError, file: string, ext: string, check: string): CliError {
  const where = err.path ? ` (${err.path}${err.line ? `:${err.line}` : ''})` : ''
  return new CliError(
    EXIT.conversion,
    `${basename(file)} is not a valid ${ext}${where}: ${err.detail}`,
    { [`${ext.slice(1)}_error`]: err.code, file: err.path, line: err.line },
    {
      reason: 'invalid_file',
      suggestion: `list every problem with \`gladoffice ${check} ${basename(file)}\``,
    },
  )
}
