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
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
} from 'node:fs'
import { basename, dirname, extname, join, sep } from 'node:path'
import { keepLineEnds } from '@gladoffice/platform/package-folder'
import { DEFAULT_ZIP_LIMITS, type ZipLimits } from '@gladoffice/zip-gate'
import { assertNotOpen } from './open-files'
import { readInput, realizedPath, writeChecked, writeOutput } from './fs'
import { CliError, EXIT } from './result'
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

/** A safe relative entry path: no empty, dot, `..` or absolute segment. */
function assertEntryPath(name: string): void {
  const parts = name.split('/')
  // a name part at most 255 UTF-8 bytes and the path at most 1,024, as the app's folder save
  if (
    !name ||
    name.includes('\\') ||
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
}

/** List `dir` into `found`; whether it holds a dot-entry or an `other`. */
function walk(dir: string, prefix: string, found: Listing, maxParts: number): boolean {
  let keeps = false
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (hidden(entry.name)) {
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
    if (found.files.length > maxParts) throw notPackage(dir, `more than ${maxParts} files`)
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

/** Refuse `path` unless the folder that holds it is still inside the package's real `root`. */
function assertInside(root: string, path: string): void {
  const parent = realpathSync(dirname(path))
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
function readEntry(root: string, path: string, cap: number): Uint8Array {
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
    return new Uint8Array(buf.buffer, buf.byteOffset, got)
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
  return readListed(dir, limits).entries
}

/** The entries of a package folder and the listing they were read from. */
function readListed(dir: string, limits: ZipLimits): { entries: PackageEntries; listing: Listing } {
  const listing: Listing = { files: [], kinds: new Map(), keeps: new Set() }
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
  const root = realpathSync(dir)
  const entries: PackageEntries = new Map()
  let left = limits.maxTotalBytes
  for (const name of names.sort()) {
    const data = readEntry(root, join(dir, ...name.split('/')), Math.min(limits.maxPartBytes, left))
    left -= data.byteLength
    entries.set(name, data)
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

/** Letter case folded: package names are compared so on every system. */
const fold = (name: string) => name.toLowerCase()

/** Where an owned file a folder now replaces waits until every write has succeeded. */
const backupOf = (rel: string) => {
  const at = rel.lastIndexOf('/') + 1
  return `${rel.slice(0, at)}.${rel.slice(at)}.gladoffice-backup`
}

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

/**
 * Write `entries` as the folder `dir`, with the rules of the app's folder save
 * (`@gladoffice/platform/package-folder`, docs/spec/gladdoc.md, Ownership): plan, then
 * write, and remove only what GladOffice owns, the regular files this save's listing found
 * as the package. The plan lists the folder once and refuses, before anything is written, a
 * bad name (a part over 255 bytes included), two entries that differ only in letter case, an
 * entry that is a file and a folder of others at once, a link on an entry's way, anything
 * not owned where a file goes (a folder, a link, a special file), and a folder the package's
 * reader could not open again (count). Names are compared case-folded. Then a file whose
 * bytes are unchanged is not touched, a new or changed one is replaced atomically
 * (`mimetype` first, the manifest last); an owned file where a folder now goes is renamed to
 * a backup beside it, deleted once every write succeeded and put back if one fails. Owned
 * files the package no longer has are removed after, one by one, and their folders only when
 * left empty. Refused while a GladOffice tab has the folder open. Returns the paths written
 * and removed.
 */
export async function writePackageFolder(
  dir: string,
  entries: PackageEntries,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Promise<{ written: string[]; removed: string[] }> {
  // the entries: safe names, none the same as another but for letter case, none both a
  // file and a folder of others
  const byFold = new Map<string, string>()
  for (const name of entries.keys()) {
    assertEntryPath(name)
    const other = byFold.get(fold(name))
    if (other !== undefined) throw conflict(name, `differs from ${other} only in letter case`)
    byFold.set(fold(name), name)
  }
  const folders = new Set<string>()
  for (const name of entries.keys())
    for (let at = name.indexOf('/'); at > 0; at = name.indexOf('/', at + 1))
      folders.add(fold(name.slice(0, at)))
  for (const name of entries.keys())
    if (folders.has(fold(name))) throw conflict(name, 'both a file and a folder of other entries')
  await assertNotOpen(realizedPath(dir))
  if (existsSync(dir) && !lstatSync(dir).isDirectory())
    throw new CliError(EXIT.file, `not a folder: ${dir}`, undefined, {
      reason: 'output_exists',
      suggestion: 'write the ZIP form to a file, or choose a folder path',
    })
  mkdirSync(dir, { recursive: true })
  for (const name of entries.keys()) assertNoLink(dir, name)
  // the plan: the folder listed once, every refusal before anything is written
  const { entries: old, listing } = readListed(dir, limits)
  // the folder as listed, case-folded: what is in each name's way
  const kindOf = new Map<string, 'file' | 'directory' | 'other'>()
  for (const [path, kind] of listing.kinds)
    if (!kindOf.has(fold(path))) kindOf.set(fold(path), kind)
  const keeps = new Set([...listing.keeps].map(fold))
  // the owned files: what this listing read as the package, by folded name
  const owned = new Map<string, string>()
  for (const name of old.keys()) if (!owned.has(fold(name))) owned.set(fold(name), name)
  const at = (rel: string) => join(dir, ...rel.split('/'))

  const writes: { name: string; out: Uint8Array; backup: string[] }[] = []
  const backedUp = new Set<string>()
  for (const name of writeOrder(entries.keys())) {
    const backup: string[] = []
    const parts = name.split('/')
    for (let i = 1; i < parts.length; i++) {
      const prefix = parts.slice(0, i).join('/')
      const kind = kindOf.get(fold(prefix))
      if (kind === 'other') throw conflict(name, `${prefix} is a link or special file`)
      // an owned file where a folder now goes waits in a backup until every write succeeded
      if (kind === 'file' && !backedUp.has(fold(prefix))) {
        const file = owned.get(fold(prefix))!
        if (lstatSync(at(backupOf(file)), { throwIfNoEntry: false }))
          throw conflict(name, `${backupOf(file)} is in the way of ${file}'s backup`)
        backedUp.add(fold(prefix))
        backup.push(file)
      }
    }
    const found = kindOf.get(fold(name))
    if (found === 'other') throw conflict(name, 'a link or special file is in its place')
    if (found === 'directory')
      throw conflict(
        name,
        keeps.has(fold(name))
          ? 'a folder holding dot-files or links is in its place'
          : 'a folder is in its place',
      )
    const before = old.get(name)
    const bytes = entries.get(name)!
    // a case-only rename is written; a text file a checkout gave CRLF line ends is not
    // written again for that alone
    const out = before ? keepLineEnds(name, before, bytes) : bytes
    if (out) writes.push({ name, out, backup })
  }
  // the folder as it will be, within the limits its reader opens it with
  let kept = 0
  for (const [path, kind] of listing.kinds)
    if (
      kind === 'other' ||
      (kind === 'directory' && listing.keeps.has(path) && !folders.has(fold(path)))
    )
      kept++
  if (entries.size + folders.size + kept > limits.maxParts)
    throw notPackage(dir, `the saved folder would hold more than ${limits.maxParts} entries`)

  const root = realpathSync(dir)
  const written: string[] = []
  const backups: string[] = []
  try {
    for (const { name, out, backup } of writes) {
      for (const file of backup) {
        assertNoLink(dir, file)
        assertInside(root, at(file))
        renameSync(at(file), at(backupOf(file)))
        backups.push(file)
      }
      const path = at(name)
      // checked before a folder is made and again at the moment of writing: the folder may
      // have changed since the start (the moment between the last check and the write stays:
      // docs/spec/gladdoc.md, Known limit)
      assertNoLink(dir, name)
      mkdirSync(dirname(path), { recursive: true })
      assertNoLink(dir, name)
      assertInside(root, path)
      writeOutput(path, out)
      written.push(name)
    }
  } catch (error) {
    // each backed-up file goes back: what this save wrote in its place is taken out first
    for (const file of backups.reverse()) {
      for (const name of written)
        if (fold(name).startsWith(`${fold(file)}/`)) {
          rmSync(at(name), { force: true })
          pruneEmpty(dirname(at(name)), at(file))
        }
      try {
        rmdirSync(at(file))
      } catch {
        // not made, or holding what someone else put there: the backup stays for them
      }
      if (!existsSync(at(file))) renameSync(at(backupOf(file)), at(file))
    }
    throw error
  }
  for (const file of backups) rmSync(at(backupOf(file)), { force: true })

  // removals: only owned files, one by one, never recursive; their folders when left empty
  const removed: string[] = []
  for (const name of [...old.keys()].sort()) {
    if (entries.has(name)) continue
    const renamed = byFold.get(fold(name))
    if (renamed !== undefined) {
      // a case-only rename: the old spelling goes only where it is a separate file still
      const before = lstatSync(at(name), { throwIfNoEntry: false })
      const now = lstatSync(at(renamed), { throwIfNoEntry: false })
      if (before?.isFile() && now && before.ino !== now.ino) {
        assertNoLink(dir, name)
        assertInside(root, at(name))
        rmSync(at(name), { force: true })
        pruneEmpty(dirname(at(name)), dir)
      }
      continue
    }
    removed.push(name)
    if (backedUp.has(fold(name))) continue
    assertNoLink(dir, name)
    assertInside(root, at(name))
    rmSync(at(name), { force: true })
    pruneEmpty(dirname(at(name)), dir)
  }
  return { written, removed }
}

/**
 * The refusal to write over a package of a newer minor (docs/format/README.md, Versions and
 * extensions): this version ignored fields of it, and saving would lose them.
 */
export const readOnlyPackage = (abs: string): CliError =>
  new CliError(
    EXIT.file,
    `${basename(abs.replace(/[\\/]+$/, ''))} was made by a newer GladOffice and is read-only: this version never writes over it`,
    undefined,
    {
      reason: 'output_exists',
      suggestion: 'write a copy with --out <path> (Save As), or update GladOffice',
    },
  )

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
): Promise<Record<string, unknown>> {
  if (form === 'zip') {
    await writeChecked(abs, pack(entries))
    return { form: 'zip', entries: entries.size }
  }
  const { written, removed } = await writePackageFolder(abs, entries)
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
