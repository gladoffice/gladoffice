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
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  statSync,
} from 'node:fs'
import { basename, dirname, extname, join, sep } from 'node:path'
import {
  GLADAUDIO_MEDIA,
  isFolderJunk,
  keepLineEnds,
  packageMimetype,
} from '@gladoffice/platform/package-folder'
import { GLADAUDIO_MIMETYPE } from '@gladoffice/platform/zip-head'
import { assertNotOpen } from './open-files'
import { readInput, realizedPath, writeChecked, writeOutput } from './fs'
import { CliError, EXIT } from './result'
import type { PackageForm } from './sniff'

/** A package's entries by their `/`-separated path. */
type PackageEntries = Map<string, Uint8Array>

/** At most this many entries in a folder read, the Office packages' part ceiling. */
const MAX_ENTRIES = 10_000

const hidden = (name: string) => name.startsWith('.')
/** a name the folder reader skips and a save never removes: a dot-file, a system file */
const skipped = (name: string) => hidden(name) || isFolderJunk(name)

/** A safe relative entry path: no empty, dot, `..` or absolute segment. */
function assertEntryPath(name: string): void {
  const parts = name.split('/')
  if (!name || name.includes('\\') || parts.some((p) => !p || p === '.' || p === '..' || hidden(p)))
    throw new CliError(EXIT.conversion, `unsafe package entry name: ${name}`, undefined, {
      reason: 'invalid_file',
    })
}

/**
 * Refuse an entry whose folders below `dir` (or the entry itself) include a link: the write
 * would land outside the package folder, and outside the allowed roots.
 */
function assertNoLink(dir: string, name: string): void {
  const parts = name.split('/')
  for (let at = 1; at <= parts.length; at++) {
    let link: boolean
    try {
      link = lstatSync(join(dir, ...parts.slice(0, at))).isSymbolicLink()
    } catch {
      return // not there yet: nothing below it is either
    }
    if (link)
      throw new CliError(
        EXIT.file,
        `${parts.slice(0, at).join('/')} in ${dir} is a link: a package folder is written only into its own folders`,
        undefined,
        { reason: 'output_exists', suggestion: 'remove the link, or write into a new folder' },
      )
  }
}

/** Every regular file under `dir` (dot-entries and links left out), by its relative path. */
function walk(dir: string, prefix: string, found: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skipped(entry.name)) continue
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) walk(join(dir, entry.name), rel, found)
    else if (entry.isFile()) found.push(rel)
    if (found.length > MAX_ENTRIES)
      throw new CliError(
        EXIT.conversion,
        `${dir}: more than ${MAX_ENTRIES} files, not a package folder`,
        undefined,
        { reason: 'invalid_file' },
      )
  }
}

/** The entries of a package folder, sorted by path. */
export function readPackageFolder(dir: string): PackageEntries {
  const names: string[] = []
  walk(dir, '', names)
  const entries: PackageEntries = new Map()
  for (const name of names.sort()) {
    const buf = readFileSync(join(dir, ...name.split('/')))
    entries.set(name, new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
  }
  return entries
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
 * removed (dot-entries and system files stay; of an audio project only the sounds of the
 * shape it writes go, docs/format/gladaudio.md). Refused while a GladOffice tab has the folder open.
 * Returns the paths written and removed.
 */
export async function writePackageFolder(
  dir: string,
  entries: PackageEntries,
): Promise<{ written: string[]; removed: string[] }> {
  for (const name of entries.keys()) assertEntryPath(name)
  await assertNotOpen(realizedPath(dir))
  if (existsSync(dir) && !lstatSync(dir).isDirectory())
    throw new CliError(EXIT.file, `not a folder: ${dir}`, undefined, {
      reason: 'output_exists',
      suggestion: 'write the ZIP form to a file, or choose a folder path',
    })
  mkdirSync(dir, { recursive: true })
  // every folder an entry goes into is a real folder below `dir`, never a link out of it
  for (const name of entries.keys()) assertNoLink(dir, name)
  const old = readPackageFolder(dir)
  const written: string[] = []
  const removed: string[] = []
  // the sounds and other parts first, the top-level files (project.json) last, so a write
  // cut short leaves the previous save whole; what is no longer an entry goes after
  const order = [...entries.keys()].sort((a, b) => +!a.includes('/') - +!b.includes('/'))
  for (const name of order) {
    const bytes = entries.get(name)!
    const before = old.get(name)
    // a text file a checkout gave CRLF line ends is not written again for that alone
    const out = before ? keepLineEnds(name, before, bytes) : bytes
    if (!out) continue
    const path = join(dir, ...name.split('/'))
    mkdirSync(dirname(path), { recursive: true })
    writeOutput(path, out)
    written.push(name)
  }
  const audio = packageMimetype(entries) === GLADAUDIO_MIMETYPE
  for (const name of old.keys()) {
    if (entries.has(name) || (audio && !GLADAUDIO_MEDIA.test(name))) continue
    const path = join(dir, ...name.split('/'))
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
