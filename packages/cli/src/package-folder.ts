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
  assertSameKind,
  isFolderJunk,
  keepLineEnds,
  packageMimetype,
  writeAudioFolder,
} from '@gladoffice/platform/package-folder'
import { GLADAUDIO_MIMETYPE } from '@gladoffice/platform/zip-head'
import { DEFAULT_ZIP_LIMITS, type ZipLimits } from '@gladoffice/zip-gate'
import { assertNotOpen, scopeEnv } from './open-files'
import { assertAllowed, readInput, realizedPath, writeChecked, writeOutput } from './fs'
import { nodeDirectory } from './node-directory'
import { CliError, EXIT } from './result'
import { assertWritable } from './write-guard'
import type { PackageForm } from './sniff'

/** A package's entries by their `/`-separated path. */
type PackageEntries = Map<string, Uint8Array>

/** A `.glad` package's ZIP limits (`@gladoffice/platform/package-folder`, docs/spec/quality.md). */
export const GLAD_LIMITS: ZipLimits = {
  maxParts: 20_000,
  maxPartBytes: 1024 ** 3,
  maxTotalBytes: 2 * 1024 ** 3,
}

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
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // a dot-entry or a system file is never read, written or removed
    if (skipped(entry.name)) {
      keeps = true
      continue
    }
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      found.kinds.set(rel, 'directory')
      if (walk(join(dir, entry.name), rel, found, maxParts)) {
        found.keeps.add(rel)
        keeps = true
      }
    } else if (entry.isFile()) {
      found.kinds.set(rel, 'file')
      found.files.push(rel)
    } else {
      found.kinds.set(rel, 'other')
      keeps = true
    }
    // folders and links count too: a tree of empty folders is refused while it is listed
    if (found.kinds.size > maxParts)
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
    return {
      data: new Uint8Array(buf.buffer, buf.byteOffset, got),
      stamp: { dev, ino, size, mtimeMs },
    }
  } finally {
    closeSync(fd)
  }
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
 * The entries of a package folder and the listing they were read from; `root` is the folder's
 * real path, resolved before the listing, that every file read must still be inside.
 */
function readListed(
  dir: string,
  limits: ZipLimits,
  root: string,
): { entries: PackageEntries; listing: Listing } {
  const listing: Listing = { files: [], kinds: new Map(), keeps: new Set(), stamps: new Map() }
  walk(dir, '', listing, limits.maxParts)
  const names = listing.files
  let total = 0
  for (const name of names) {
    const size = lstatSync(join(dir, ...name.split('/'))).size
    total += size
    if (size > limits.maxPartBytes)
      throw notPackage(dir, `${name} is ${size} bytes (limit ${limits.maxPartBytes} a file)`)
    if (total > limits.maxTotalBytes)
      throw notPackage(dir, `its files are over ${limits.maxTotalBytes} bytes in all`)
  }
  // the checks above hold for what is read: one descriptor per file, inside the package
  const entries: PackageEntries = new Map()
  let left = limits.maxTotalBytes
  for (const name of names.sort()) {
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
 * Refuse to write `name` when a folder on its way inside `dir`, or the file itself, is a link:
 * the write would land outside the package and past GLADOFFICE_ALLOWED_ROOTS, which were
 * checked for `dir` alone.
 */
function assertNoLink(dir: string, name: string): void {
  let path = dir
  for (const part of name.split('/')) {
    path = join(path, part)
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
 * Remove `dir` and its parents up to `root` while they are empty: never recursive, and a
 * folder that is not empty (something appeared in it) is left without an error.
 */
function pruneEmpty(dir: string, root: string): void {
  while (dir.length > root.length && dir.startsWith(root + sep)) {
    try {
      rmdirSync(dir)
    } catch {
      return
    }
    dir = dirname(dir)
  }
}

/**
 * A name folded as a case-insensitive or normalising volume may see it (NFKC, then upper and
 * lower case, so `ſ` folds to `s`): names that fold equal are one file there.
 */
const fold = (name: string) => name.normalize('NFKC').toUpperCase().toLowerCase()

/** the manifests a package's reader starts from: written after every file they name */
const MANIFESTS = ['document.json', 'workbook.json']

/** `mimetype` first, the manifests last, the rest by name (as the app's folder save) */
function writeOrder(names: Iterable<string>): string[] {
  const rank = (path: string) => (path === 'mimetype' ? 0 : MANIFESTS.includes(path) ? 2 : 1)
  return [...names].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
}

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
 * The codec's ownership rule (docs/spec/gladdoc.md, the CLI's folder write, Ownership): from
 * the folder's old entries, the paths its previous manifest makes its own, or null when the
 * codec's reader rejects it (then nothing is owned).
 */
type PackageOwner = (old: PackageEntries) => Set<string> | null | Promise<Set<string> | null>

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

const moved = (path: string) =>
  new CliError(EXIT.file, `${path} moved while it was saved; the save stopped`, undefined, {
    reason: 'invalid_file',
  })

/**
 * Make the folders `parts` below the real folder `base`, one at a time and never recursively:
 * each is looked at with lstat before it is made and after (a folder, not a link), and the
 * folder it was made in must still be where it was; a folder made through a parent that
 * became a link is taken away again and the save stops.
 */
function makeFolders(base: string, parts: string[]): void {
  let path = base
  for (const part of parts) {
    const parent = path
    path = join(parent, part)
    let stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) {
      mkdirSync(path)
      if (realpathSync(parent) !== parent) {
        try {
          rmdirSync(path)
        } catch {
          // not empty: someone else's now, left to them
        }
        throw moved(parent)
      }
      stat = lstatSync(path)
    }
    if (!stat.isDirectory())
      throw new CliError(
        EXIT.file,
        `${path} is a link or a file: no folder is made through it`,
        undefined,
        {
          reason: 'invalid_file',
        },
      )
  }
}

/**
 * Write `entries` as the folder `dir`, with the rules of docs/spec/gladdoc.md (the CLI's
 * folder write): plan, then write. The folder's real path is resolved once and every step
 * goes under it. GladOffice owns `mimetype`, the manifest and what `owner` says the previous
 * manifest lists; nothing when there is none. The plan lists the folder once and refuses,
 * before anything is written, a bad name, two entries (or folders) that fold equal, an entry
 * that is a file and a folder of others at once, a link on an entry's way, a file↔folder
 * change, a name that folds equal to a different existing one (a case-only or
 * normalisation-only rename included), a file not owned where a file goes, and a folder its
 * reader could not open again (count, a part's bytes as written, the total). Then a new or
 * changed file is replaced atomically (`mimetype` first, the manifest last), and after every
 * write the owned files the package no longer has are removed, each still a regular file, and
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
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
  owner: PackageOwner = () => null,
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
  // the folders still missing, made one by one below the nearest that is there
  const missing: string[] = []
  let base = real
  while (!lstatSync(base, { throwIfNoEntry: false }) && dirname(base) !== base) {
    missing.unshift(basename(base))
    base = dirname(base)
  }
  makeFolders(base, missing)
  const root = realpathSync(real)
  if (root !== real) throw moved(dir)
  const at = (rel: string) => join(root, ...rel.split('/'))
  for (const name of entries.keys()) assertNoLink(root, name)
  // an audio project's: only what GladOffice owns (the platform's writer, as the app's),
  // under the folder's real path; each write and removal checked for a link as it happens
  if (packageMimetype(entries) === GLADAUDIO_MIMETYPE) {
    const { written, removed } = await writeAudioFolder(nodeDirectory(root, writeOutput), entries)
    return { written, removed }
  }
  // the plan: the folder listed once, every refusal before anything is written
  const { entries: old, listing } = readListed(root, limits, root)
  const listed = await owner(old)
  const owns = (name: string) => !!listed?.has(name)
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
  const writes: { name: string; out: Uint8Array }[] = []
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
    const before = old.get(name)
    // a text file a checkout gave CRLF line ends keeps them, and is not written for them alone
    const out = before ? keepLineEnds(name, before, entries.get(name)!) : entries.get(name)!
    // a file the previous manifest does not list is never written over nor made the
    // package's, even with the same bytes
    if (before && !owns(name))
      throw anotherName(name, "a file the folder's previous manifest does not list is in its place")
    const size = (out ?? before!).byteLength
    if (size > limits.maxPartBytes)
      throw notPackage(root, `${name} would be ${size} bytes (limit ${limits.maxPartBytes} a file)`)
    sizes.set(name, size)
    if (out) writes.push({ name, out })
  }
  // removals: the owned files the package no longer has
  const removals = [...old.keys()].filter((name) => !entries.has(name) && owns(name)).sort()
  for (const [name, data] of old)
    if (!entries.has(name) && !owns(name)) sizes.set(name, data.byteLength)
  // the folder as it will be, within the limits its reader opens it with
  let total = 0
  for (const size of sizes.values()) total += size
  if (total > limits.maxTotalBytes)
    throw notPackage(root, `its files would be over ${limits.maxTotalBytes} bytes in all`)
  const final = new Set<string>()
  const add = (path: string) => {
    final.add(path)
    addParents(path, final)
  }
  for (const name of sizes.keys()) add(name)
  const emptied = new Set<string>()
  for (const name of removals) addParents(name, emptied)
  for (const [path, kind] of listing.kinds)
    if (
      kind === 'other' ||
      (kind === 'directory' && (listing.keeps.has(path) || !emptied.has(path)))
    )
      add(path)
  if (final.size > limits.maxParts)
    throw notPackage(
      root,
      `the saved folder would hold more than ${limits.maxParts} files and folders`,
    )

  // checked before a folder is made and again at the moment of writing: the folder may have
  // changed since the start (what is left: docs/spec/gladdoc.md, Known limits)
  const written: string[] = []
  for (const { name, out } of writes) {
    const path = at(name)
    assertNoLink(root, name)
    assertInside(root, path)
    makeFolders(root, name.split('/').slice(0, -1))
    assertNoLink(root, name)
    assertInside(root, path)
    // right before the write: nothing there, or the very file the plan read (same device,
    // inode, size and time), never one another program put or saved there since
    const now = lstatSync(path, { throwIfNoEntry: false })
    const planned = listing.stamps.get(name)
    if (
      now &&
      !(
        planned &&
        now.isFile() &&
        now.dev === planned.dev &&
        now.ino === planned.ino &&
        now.size === planned.size &&
        now.mtimeMs === planned.mtimeMs
      )
    )
      throw conflict(name, 'another program changed it while the save was planned')
    writeOutput(path, out)
    written.push(name)
  }
  // then the removals: each still a regular file, one by one, never recursive; their folders
  // only when left empty
  const removed: string[] = []
  for (const name of removals) {
    const path = at(name)
    const slash = name.lastIndexOf('/')
    if (slash > 0) assertNoLink(root, name.slice(0, slash))
    assertInside(root, path)
    if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) continue
    rmSync(path, { force: true })
    removed.push(name)
    pruneEmpty(dirname(path), root)
  }
  return { written, removed }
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
  /** the codec's ownership rule; an audio project's folder writer has its own (none here) */
  owner?: PackageOwner,
): Promise<Record<string, unknown>> {
  if (form === 'zip') {
    await writeChecked(abs, pack(entries))
    return { form: 'zip', entries: entries.size }
  }
  const { written, removed } = await writePackageFolder(abs, entries, undefined, owner)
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
