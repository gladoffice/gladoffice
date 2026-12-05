// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import {
  basename,
  delimiter,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
import { assertPackageWithinLimits } from './limits'
import { assertOfficeInput, folderMimetype, packageForm, type OfficeFamily } from './sniff'
import { assertNotOpen, noteInput, type OwnTab } from './open-files'
import { CliError, EXIT, type ErrorHints } from './result'
import { assertWritable } from './write-guard'

const MISSING: ErrorHints = { reason: 'missing_argument' }

/** What path resolution needs from the command context. */
export interface PathContext {
  cwd: string
  env: NodeJS.ProcessEnv
}

/**
 * GLADOFFICE_ALLOWED_ROOTS: PATH-style list of directories gladoffice may read from and
 * write to. Unset means unrestricted. Roots are compared after resolving
 * symlinks so a link inside a root cannot point out of it.
 */
export function allowedRoots(env: NodeJS.ProcessEnv): string[] | null {
  const raw = env.GLADOFFICE_ALLOWED_ROOTS
  if (raw === undefined || raw.trim() === '') return null
  return raw
    .split(delimiter)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => realizedPath(resolve(p)))
}

/** Real location of a path that may not exist yet: the nearest existing ancestor's realpath plus the rest. */
export function realizedPath(abs: string): string {
  const tail: string[] = []
  let dir = abs
  while (!existsSync(dir)) {
    tail.unshift(basename(dir))
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  const real = existsSync(dir) ? realpathSync(dir) : dir
  return tail.length ? join(real, ...tail) : real
}

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path)
  // a name that merely starts with ".." (e.g. "..hidden") is still inside
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/** Whether a path is inside the allowed roots (always, with none set); nothing is probed. */
export function isAllowed(abs: string, env: NodeJS.ProcessEnv): boolean {
  const roots = allowedRoots(env)
  if (!roots) return true
  const real = realizedPath(abs)
  return roots.some((root) => isInside(root, real))
}

export function assertAllowed(
  abs: string,
  env: NodeJS.ProcessEnv,
  purpose: 'read' | 'write',
): string {
  if (!isAllowed(abs, env)) {
    const roots = allowedRoots(env)
    throw new CliError(
      EXIT.file,
      `refusing to ${purpose} outside GLADOFFICE_ALLOWED_ROOTS: ${abs}`,
      { allowed_roots: roots },
      {
        reason: 'outside_allowed_roots',
        suggestion: 'use a path under one of detail.allowed_roots',
      },
    )
  }
  return abs
}

/**
 * A path as the user means it: `~` and `~/…` are the home folder (a harness passes the
 * path without a shell to expand it), a relative path is under the working directory.
 */
export function absolutePath(path: string, ctx: PathContext): string {
  const home = ctx.env.HOME || ctx.env.USERPROFILE || homedir()
  const expanded = path === '~' ? home : /^~[\\/]/.test(path) ? join(home, path.slice(2)) : path
  return isAbsolute(expanded) ? expanded : resolve(ctx.cwd, expanded)
}

/**
 * An input file, checked: inside the allowed roots, present, and within the package
 * limits. A command that reads an Office file passes `office`: its kind (`docx`, `xlsx`,
 * `pptx`), or `any` for the kind the extension says; the file must then be a package of
 * that kind (sniff.ts). A `.gladdoc` (a ZIP or its folder) is a Word document's input, a
 * `.gladsheet` a workbook's.
 */
export function resolveInput(
  path: string | undefined,
  ctx: PathContext,
  office?: OfficeFamily | 'any',
): string {
  if (!path) throw new CliError(EXIT.usage, 'missing <file> argument', undefined, MISSING)
  const abs = absolutePath(path, ctx)
  assertAllowed(abs, ctx.env, 'read')
  if (!existsSync(abs)) throw new CliError(EXIT.file, `file not found: ${abs}`)
  // the folder form of a .gladdoc is a Word document's input (docs/spec/gladdoc.md), of a
  // .gladsheet a workbook's (docs/spec/gladsheet.md); a `.glad` folder is a design wherever a
  // `.glad` file is (docs/spec/ai.md, The folder form)
  const folder =
    ((office === 'docx' || office === 'any') && packageForm(abs, 'gladdoc') === 'folder') ||
    ((office === 'xlsx' || office === 'any') && packageForm(abs, 'gladsheet') === 'folder') ||
    // a `.gladaudio` folder is a project wherever a file is (docs/format/gladaudio.md)
    packageForm(abs, 'gladaudio') === 'folder' ||
    isGladFolder(abs)
  if (folder) {
    noteInput(realizedPath(abs))
    return abs
  }
  if (!statSync(abs).isFile()) throw new CliError(EXIT.file, `not a file: ${abs}`)
  assertPackageWithinLimits(abs, extension(abs))
  if (office) assertOfficeInput(abs, extension(abs), office === 'any' ? undefined : office)
  noteInput(realizedPath(abs))
  return abs
}

/** Windows: antivirus or the indexer briefly locks the rename target. */
const RETRYABLE_RENAME = new Set(['EPERM', 'EACCES', 'EBUSY'])
const RENAME_RETRIES = 4

/**
 * The CLI's writer of documents and outputs: a file open in a GladOffice tab is refused
 * (`file_open_in_app`, docs/spec/agent-connector.md, Open files), except for the tab
 * `own` that is being saved; then `writeOutput` writes it.
 */
export async function writeChecked(
  abs: string,
  bytes: Uint8Array | string,
  options: { own?: OwnTab; env?: NodeJS.ProcessEnv } = {},
): Promise<void> {
  await assertNotOpen(realizedPath(abs), options)
  // never over an audio project of a newer version, whatever is written (write-guard.ts)
  await assertWritable(abs)
  writeOutput(abs, await officeRepaired(abs, bytes))
}

/** A Word, Excel or PowerPoint package gets the Office compatibility repair as the last
 * step of its save (docs/spec/architecture.md, Office compatibility on save); its WebP and
 * AVIF pictures become PNG or JPEG through the local browser, else stay and are reported. */
async function officeRepaired(abs: string, bytes: Uint8Array | string) {
  if (typeof bytes === 'string') return bytes
  const { officeKind, repairPackage } = await import('@gladoffice/ooxml-repair')
  const kind = officeKind(abs)
  if (!kind) return bytes
  const { pictureConverter } = await import('./formats/picture-convert')
  const pictures = pictureConverter()
  try {
    // Node's DecompressionStream is no faster than fflate (the browser's is)
    return await repairPackage(bytes, kind, { convertPicture: pictures.convert, inflate: null })
  } finally {
    await pictures.close()
    const missed = pictures.missed()
    if (missed)
      process.stderr.write(
        `gladoffice: ${missed.count} WebP or AVIF picture(s) in ${abs} stay as they are, ` +
          `which Office before Microsoft 365 cannot show: converting them ${missed.reason} ` +
          `(install Chrome, Chromium or Edge, or set CHROME_PATH)\n`,
      )
  }
}

/**
 * Same-directory temp file + rename: an interrupted `apply` leaves the old
 * file or the new one, never a truncated one. The target's mode is kept and a
 * locked target is retried with backoff. If replacement still fails, the
 * original stays intact. Documents go through `writeChecked`; this writes the
 * CLI's own files (agent configurations) directly.
 */
export function writeOutput(abs: string, bytes: Uint8Array | string): void {
  // a short name: a 255-byte file name must still leave room for its temporary file
  const tmp = join(dirname(abs), `.gladoffice-${randomBytes(6).toString('hex')}.tmp`)
  const mode = existsSync(abs) ? statSync(abs).mode & 0o7777 : undefined
  try {
    writeFileSync(tmp, bytes, mode === undefined ? {} : { mode })
    if (mode !== undefined) chmodSync(tmp, mode)
    for (let attempt = 0; ; attempt++) {
      try {
        renameSync(tmp, abs)
        return
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? ''
        if (!RETRYABLE_RENAME.has(code)) throw err
        if (attempt >= RENAME_RETRIES) {
          throw new CliError(EXIT.file, `could not replace the locked output: ${abs}`, undefined, {
            reason: 'output_exists',
            suggestion:
              'close the program locking the file and retry, or save to another --out path',
          })
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * 2 ** attempt)
      }
    }
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
}

interface OutputOptions {
  /** used when `spec` is absent (edit in place, derived name) */
  fallback?: string
  /** the user passed --force: overwrite an existing output, write a GUI-open file */
  force?: boolean
  /** Refuse an existing output unless forced. 'required' always needs a new path. */
  fresh?: boolean | 'required'
}

/**
 * The single place an output path is resolved, policy-checked and its
 * directory created.
 */
export function resolveOutput(
  spec: string | undefined,
  ctx: PathContext,
  opts: OutputOptions = {},
): string {
  // `--out=` parses to an empty string, not to undefined: falling through to
  // the fallback would redirect the write onto the input file, so refuse the
  // empty value the way the fallback's absence is refused
  if (spec === '') throw new CliError(EXIT.usage, 'missing --out <path>', undefined, MISSING)
  const abs = spec ? absolutePath(spec, ctx) : opts.fallback
  if (!abs) throw new CliError(EXIT.usage, 'missing --out <path>', undefined, MISSING)
  assertAllowed(abs, ctx.env, 'write')
  if (opts.fresh === 'required' && existsSync(abs))
    throw new CliError(EXIT.file, `output exists: ${abs}; choose a new --out path`, undefined, {
      reason: 'output_exists',
    })
  if (opts.fresh && !opts.force && existsSync(abs)) {
    throw new CliError(EXIT.file, `output exists: ${abs} (use --force to overwrite)`, undefined, {
      reason: 'output_exists',
      suggestion: 'pass --force to overwrite, or choose another --out',
    })
  }
  mkdirSync(dirname(abs), { recursive: true })
  return abs
}

/**
 * A sound or music file's destination (docs/format/gladaudio.md, One save rule): the path as
 * given checked against the allowed roots first, so nothing outside them is looked at (review
 * r13); then made canonical once (a symlink's target, through linked folders too; a link to
 * nothing is refused, never replaced by a file), the allowed-roots and existing-output checks
 * run again on that path, and `toSource` when it is the source by file identity
 * (isSourceFile). The caller writes exactly `path` (writeOutput replaces it by rename, never
 * through a link made since).
 */
export function resolveSoundOutput(
  spec: string | undefined,
  ctx: PathContext,
  opts: OutputOptions,
  source: string,
): { path: string; toSource: boolean } {
  if (spec === '') throw new CliError(EXIT.usage, 'missing --out <path>', undefined, MISSING)
  const abs = spec ? absolutePath(spec, ctx) : opts.fallback
  if (!abs) throw new CliError(EXIT.usage, 'missing --out <path>', undefined, MISSING)
  assertAllowed(abs, ctx.env, 'write')
  let link = false
  try {
    link = lstatSync(abs).isSymbolicLink()
  } catch {
    // nothing there yet
  }
  if (link && !existsSync(abs))
    throw new CliError(EXIT.file, `${abs} is a symlink to nothing: it is not written`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'give --out the path of a file, or fix the link',
    })
  const path = resolveOutput(realizedPath(abs), ctx, { ...opts, fallback: undefined })
  return { path, toSource: isSourceFile(path, source) }
}

/** a file's identity: its device and inode (undefined when nothing is there) */
const fileId = (path: string): string | undefined => {
  try {
    const s = statSync(path, { bigint: true })
    return `${s.dev}:${s.ino}`
  } catch {
    return undefined
  }
}

/**
 * Whether `path` is the source by file identity (device and inode), never by spelling, so a
 * case-insensitive volume or another link to it is the source too; for a folder (a project's
 * folder form) any path inside it is (review r12)
 */
function isSourceFile(path: string, source: string): boolean {
  const id = fileId(source)
  if (!id) return false
  if (fileId(path) === id) return true
  if (!statSync(source).isDirectory()) return false
  for (let dir = dirname(path); ; dir = dirname(dir)) {
    if (fileId(dir) === id) return true
    if (dirname(dir) === dir) return false
  }
}

/** a render whose destination is its own file (or inside it): refused, nothing is written */
export const renderOverSource = (source: string): CliError =>
  new CliError(
    EXIT.file,
    `the output is ${basename(source)} itself: a render never replaces the file it renders`,
    undefined,
    { reason: 'invalid_argument', suggestion: 'give --out another file' },
  )

export function readInput(abs: string): Uint8Array {
  const buf = readFileSync(abs)
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}

/** A path's format by its extension; a `.glad` folder is `glad` whatever its name. */
export function extension(path: string): string {
  return isGladFolder(path) ? 'glad' : extname(path).slice(1).toLowerCase()
}

/** A folder is a `.glad` folder when its `mimetype` file names the package (a final newline
 * allowed), whatever the folder's name (docs/spec/editors/design.md, The folder form). */
export function isGladFolder(abs: string): boolean {
  try {
    if (!statSync(abs).isDirectory()) return false
    return folderMimetype(abs)?.replace(/\r?\n$/, '') === GLAD_MIMETYPE
  } catch {
    return false
  }
}

/** Whether a path is a folder with nothing in it. */
export const isEmptyFolder = (abs: string): boolean =>
  existsSync(abs) && statSync(abs).isDirectory() && readdirSync(abs).length === 0
