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
  if (!name || name.includes('\\') || parts.some((p) => !p || p === '.' || p === '..' || hidden(p)))
    throw new CliError(EXIT.conversion, `unsafe package entry name: ${name}`, undefined, {
      reason: 'invalid_file',
    })
}

const notPackage = (dir: string, what: string) =>
  new CliError(EXIT.conversion, `${dir}: ${what}, not a package folder`, undefined, {
    reason: 'invalid_file',
  })

/** Every regular file under `dir` (dot-entries and links left out), by its relative path. */
function walk(dir: string, prefix: string, found: string[], maxParts: number): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (hidden(entry.name)) continue
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) walk(join(dir, entry.name), rel, found, maxParts)
    else if (entry.isFile()) found.push(rel)
    if (found.length > maxParts) throw notPackage(dir, `more than ${maxParts} files`)
  }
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
  const names: string[] = []
  walk(dir, '', names, limits.maxParts)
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
  return entries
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
  }
}

/** Remove `dir` and its parents up to `root` while they are empty. */
function pruneEmpty(dir: string, root: string): void {
  while (dir.length > root.length && dir.startsWith(root + sep)) {
    if (readdirSync(dir).length) return
    rmdirSync(dir)
    dir = dirname(dir)
  }
}

/**
 * Write `entries` as the folder `dir`: a file whose bytes are unchanged is not touched,
 * a new or changed one is replaced atomically, and a file the package no longer has is
 * removed (dot-entries stay). Refused while a GladOffice tab has the folder open.
 * Returns the paths written and removed.
 */
export async function writePackageFolder(
  dir: string,
  entries: PackageEntries,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Promise<{ written: string[]; removed: string[] }> {
  for (const name of entries.keys()) assertEntryPath(name)
  await assertNotOpen(realizedPath(dir))
  if (existsSync(dir) && !lstatSync(dir).isDirectory())
    throw new CliError(EXIT.file, `not a folder: ${dir}`, undefined, {
      reason: 'output_exists',
      suggestion: 'write the ZIP form to a file, or choose a folder path',
    })
  mkdirSync(dir, { recursive: true })
  for (const name of entries.keys()) assertNoLink(dir, name)
  const old = readPackageFolder(dir, limits)
  const root = realpathSync(dir)
  const written: string[] = []
  const removed: string[] = []
  for (const [name, bytes] of entries) {
    const before = old.get(name)
    // a text file a checkout gave CRLF line ends is not written again for that alone
    const out = before ? keepLineEnds(name, before, bytes) : bytes
    if (!out) continue
    const path = join(dir, ...name.split('/'))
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
  for (const name of old.keys()) {
    if (entries.has(name)) continue
    const path = join(dir, ...name.split('/'))
    assertNoLink(dir, name)
    assertInside(root, path)
    rmSync(path, { force: true })
    pruneEmpty(dirname(path), dir)
    removed.push(name)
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
