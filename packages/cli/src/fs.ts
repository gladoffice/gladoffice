// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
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
import { STAGED_COPY } from '@gladoffice/platform/folder-writes'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
import { assertPackageWithinLimits, FAMILY } from './limits'
import { assertOfficeInput, folderMimetype, packageForm, type OfficeFamily } from './sniff'
import {
  assertNotOpen,
  noteInput,
  type OwnTab,
  warnCellTextCut,
  warnOfficeLock,
  warnSignatureRemoved,
} from './open-files'
import { assertUnchanged, forgetRead, noteRead, withReads } from './read-files'
import { CliError, EXIT, type ErrorHints } from './result'
import { assertWritable } from './write-guard'

export const MISSING: ErrorHints = { reason: 'missing_argument' }

/** What path resolution needs from the command context. */
export interface PathContext {
  cwd: string
  env: NodeJS.ProcessEnv
  /** a command's advisories for its result, where the caller is a command (registry.ts) */
  warn?: (warning: { code: string; message: string; suggestion?: string }) => void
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
  return insideRoots(realizedPath(abs), env)
}

/** whether a path already made real is inside the allowed roots (always, with none set) */
export function insideRoots(real: string, env: NodeJS.ProcessEnv): boolean {
  const roots = allowedRoots(env)
  return !roots || roots.some((root) => isInside(root, real))
}

/** the refusal of a path outside the allowed roots */
export const outsideRoots = (abs: string, env: NodeJS.ProcessEnv, purpose: 'read' | 'write') =>
  new CliError(
    EXIT.file,
    `refusing to ${purpose} outside GLADOFFICE_ALLOWED_ROOTS: ${abs}`,
    { allowed_roots: allowedRoots(env) },
    {
      reason: 'outside_allowed_roots',
      suggestion: 'use a path under one of detail.allowed_roots',
    },
  )

export function assertAllowed(
  abs: string,
  env: NodeJS.ProcessEnv,
  purpose: 'read' | 'write',
): string {
  if (!isAllowed(abs, env)) throw outsideRoots(abs, env, purpose)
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
 * Whether an apply makes its file: the path does not exist yet and the batch's first op
 * creates the document (`creator`; docs/spec/agent-editors.md, New files).
 */
export function createsFile(
  path: string | undefined,
  ctx: PathContext,
  ops: readonly unknown[],
  creator: string,
): boolean {
  return (
    !!path &&
    (ops[0] as { op?: unknown } | null)?.op === creator &&
    !existsSync(absolutePath(path, ctx))
  )
}

export function resolveInputPath(path: string | undefined, ctx: PathContext): string {
  if (!path) throw new CliError(EXIT.usage, 'missing <file> argument', undefined, MISSING)
  const abs = absolutePath(path, ctx)
  assertAllowed(abs, ctx.env, 'read')
  if (!existsSync(abs)) throw new CliError(EXIT.file, `file not found: ${abs}`)
  return abs
}

/**
 * An input file, checked: inside the allowed roots, present, and within the package
 * limits. A command that reads an Office file passes `office`: its kind (`docx`, `xlsx`,
 * `pptx`), or `any` for the kind the extension says; the file must then be a package of
 * that kind (sniff.ts). A `.gladdoc` (a ZIP or its folder) is a Word document's input, a
 * `.gladsheet` a workbook's. An encrypted Office file passes: formats/docx-password.ts opens
 * it or refuses it.
 */
export function resolveInput(
  path: string | undefined,
  ctx: PathContext,
  office?: OfficeFamily | 'any',
): string {
  const abs = resolveInputPath(path, ctx)
  // the folder form of a .gladdoc is a Word document's input (docs/spec/gladdoc.md), of a
  // .gladsheet a workbook's (docs/spec/gladsheet.md); a `.glad` folder is a design wherever a
  // `.glad` file is (docs/spec/ai.md, The folder form)
  const folder =
    ((office === 'docx' || office === 'any') && packageForm(abs, 'gladdoc') === 'folder') ||
    ((office === 'xlsx' || office === 'any') && packageForm(abs, 'gladsheet') === 'folder') ||
    // a `.gladaudio` folder is a project wherever a file is (docs/format/gladaudio.md)
    packageForm(abs, 'gladaudio') === 'folder' ||
    // and a `.gladimage` folder a picture (docs/spec/gladimage.md)
    packageForm(abs, 'gladimage') === 'folder' ||
    isGladFolder(abs)
  if (folder) {
    noteInput(realizedPath(abs))
    return abs
  }
  if (!statSync(abs).isFile())
    throw new CliError(EXIT.file, `not a file: ${abs}`, undefined, { reason: 'invalid_file' })
  assertPackageWithinLimits(abs, extension(abs))
  if (office) assertOfficeInput(abs, extension(abs), office === 'any' ? undefined : office)
  noteInput(realizedPath(abs))
  return abs
}

/** Windows: antivirus or the indexer briefly locks the rename target. */
const RETRYABLE_RENAME = new Set(['EPERM', 'EACCES', 'EBUSY'])
const RENAME_RETRIES = 4
/** what a volume that knows no sync answers (EISDIR: Node's name for Windows' invalid function) */
const NO_SYNC = new Set(['EINVAL', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'ENOTTY', 'EISDIR'])

/**
 * The CLI's writer of documents and outputs: a file open in a GladOffice tab is refused
 * (`file_open_in_app`, docs/spec/agent-connector.md, Open files), except for the tab
 * `own` that is being saved; then `writeOutput` writes it. `encrypt` encrypts the repaired
 * package (an encrypted file keeps its password, formats/docx-password.ts).
 */
export async function writeChecked(
  abs: string,
  bytes: Uint8Array | string,
  options: {
    own?: OwnTab
    env?: NodeJS.ProcessEnv
    encrypt?: (plain: Uint8Array) => Promise<Uint8Array>
  } = {},
): Promise<void> {
  await preflightWrite(abs, options)
  let repaired = await officeRepaired(abs, bytes)
  const held = heldInput.getStore()
  const plain = repaired
  const encrypt = options.encrypt ?? (FAMILY[extension(abs)] && held?.encrypt)
  if (encrypt && typeof plain !== 'string') repaired = await encrypt(plain)
  // asked again right before the write: a tab may have opened the file, or a newer version
  // been saved, while the repair ran; the write itself is synchronous from here
  await preflightWrite(abs, options)
  writeOutput(abs, repaired)
  // the workbook engine reads back what it wrote
  if (held && typeof plain !== 'string' && ((held.encrypt && encrypt) || held.files.has(abs)))
    held.files.set(abs, plain)
  warnOfficeLock(realizedPath(abs))
}

/**
 * The checks a write runs before its bytes, for a caller that writes several files and checks
 * them all first (render --labels): not open in the app, never over an audio project of a newer
 * version, whatever is written (write-guard.ts)
 */
export async function preflightWrite(
  abs: string,
  options: { own?: OwnTab; env?: NodeJS.ProcessEnv } = {},
): Promise<void> {
  await assertNotOpen(realizedPath(abs), options)
  await assertWritable(abs)
}

/** A Word, Excel or PowerPoint package gets the Office compatibility repair as the last
 * step of its save (docs/spec/architecture.md, Office compatibility on save); its WebP and
 * AVIF pictures become PNG or JPEG through the local browser, else stay and are reported. */
async function officeRepaired(abs: string, bytes: Uint8Array | string) {
  if (typeof bytes === 'string') return bytes
  const { officeKind, repairPackage } = await import('@gladoffice/ooxml-repair')
  const kind = officeKind(abs)
  if (!kind) return bytes
  if ((await import('@gladoffice/ooxml-repair/has-signature')).hasSignature(bytes))
    warnSignatureRemoved(abs)
  const { pictureConverter } = await import('./formats/picture-convert')
  const pictures = pictureConverter()
  try {
    // Node's DecompressionStream is no faster than fflate (the browser's is)
    return await repairPackage(bytes, kind, {
      convertPicture: pictures.convert,
      inflate: null,
      textCut: () => warnCellTextCut(abs),
    })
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

/** A refused write as an error on the file asked for; the system's names the temporary one. */
function writeRefused(err: unknown, abs: string): unknown {
  const code = (err as NodeJS.ErrnoException).code
  if (code === 'ENOSPC')
    return new CliError(EXIT.file, `no space left on the disk to write ${abs}`, undefined, {
      reason: 'not_writable',
    })
  if (!['EACCES', 'EPERM', 'EROFS'].includes(code ?? '')) return err
  return new CliError(
    EXIT.file,
    `cannot write ${abs}: its folder is read-only or not yours to write to`,
    undefined,
    { reason: 'not_writable', suggestion: 'choose an --out path in a folder you can write to' },
  )
}

/**
 * Same-directory temp file + rename: an interrupted `apply` leaves the old
 * file or the new one, never a truncated one. A file the command read is replaced only
 * while it still holds what was read (read-files.ts). The target's mode is kept and a
 * locked target is retried with backoff. If replacement still fails, the
 * original stays intact. Documents go through `writeChecked`; this writes the
 * CLI's own files (agent configurations) directly. Inside a command (`withWrites`) an
 * output `resolveOutput` found missing is created only if it is still missing, and every
 * file written is recorded. Given `existing`, the file is always created only if missing,
 * and `existing()` is thrown when it is not.
 */
export function writeOutput(
  asked: string,
  bytes: Uint8Array | string,
  existing?: () => Error,
): void {
  const link = lstatSync(asked, { throwIfNoEntry: false })?.isSymbolicLink()
  if (landsOnInput(asked)) throw overInput(asked)
  // a link to nothing: writing would create its target, wherever it points
  if (link && !existsSync(asked))
    throw new CliError(EXIT.file, `${asked} is a link to a missing file; not written`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'remove the link, or choose another output path',
    })
  // a link is written through to the target the path policy checked (realizedPath): the
  // rename beside the link would put the document where the link is, outside the roots
  const abs = link ? realpathSync(asked) : asked
  // a short name: a 255-byte file name must still leave room for its temporary file
  const tmp = join(dirname(abs), `.gladoffice-${randomBytes(6).toString('hex')}.tmp`)
  const scope = writes.getStore()
  const create = existing !== undefined || scope?.creates.has(asked)
  const target = create ? undefined : statSync(abs, { throwIfNoEntry: false })
  if (target?.isDirectory())
    throw new CliError(EXIT.file, `not a file: ${asked}`, undefined, { reason: 'not_writable' })
  const mode = target && target.mode & 0o7777
  // the rename below asks the folder's permission only, never the file's own
  if (mode !== undefined && !(mode & 0o222))
    throw new CliError(EXIT.file, `${asked} is write-protected; not written`, undefined, {
      reason: 'not_writable',
      suggestion: 'choose another --out path, or make the file writable',
    })
  // Node dispatches signals after the synchronous rename or cleanup. Let servers keep their handlers.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    if (process.listenerCount(signal)) continue
    const stop = () => process.kill(process.pid, signal)
    process.once(signal, stop)
    setImmediate(() => process.off(signal, stop)).unref()
  }
  try {
    const fd = openSync(tmp, 'wx', mode)
    try {
      writeFileSync(fd, bytes)
      // a folder save's copies only hold room, and go before their files are replaced;
      // an empty file has no bytes to lose
      if (bytes.length && !basename(asked).startsWith(STAGED_COPY)) syncFile(fd)
    } finally {
      closeSync(fd)
    }
    if (create) {
      // read, and deleted since: not made anew
      assertUnchanged(realizedPath(abs))
      createNew(tmp, asked, existing ?? (() => outputExists(asked)))
      rmSync(tmp, { force: true })
    } else replaceWith(tmp, abs, mode)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw writeRefused(err, asked)
  }
  // written once, the file is this command's own: a second write replaces it
  scope?.creates.delete(asked)
  forgetRead(realpathSync(abs))
  scope?.written.add(asked)
}

/**
 * The file's bytes on the disk itself: a file system may record a rename before the bytes, and a
 * computer switched off then has an empty file under the document's name
 * (docs/spec/desktop-atomic-save.md).
 */
function syncFile(fd: number): void {
  try {
    fsyncSync(fd)
  } catch (err) {
    // a volume that knows no such request (some network shares) still takes the file
    if (!NO_SYNC.has((err as NodeJS.ErrnoException).code ?? '')) throw err
  }
}

/** `tmp` as the new file `abs`, which must still not exist: another caller may have made it */
function createNew(tmp: string, abs: string, existing: () => Error): void {
  try {
    try {
      linkSync(tmp, abs)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw err
      // a file system without hard links (FAT, some network shares): an empty file takes the
      // name, then the whole one its place; a copy cut short would leave a partial document
      closeSync(openSync(abs, 'wx'))
      // bytes there are another program's, which took the name while a rename was tried again
      const taken = () => !!statSync(abs, { throwIfNoEntry: false })?.size
      try {
        replaceWith(tmp, abs, undefined, () => {
          if (taken()) throw existing()
        })
      } catch (failed) {
        if (!taken()) rmSync(abs, { force: true })
        throw failed
      }
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw existing()
    throw err
  }
}

function replaceWith(tmp: string, abs: string, mode: number | undefined, check?: () => void): void {
  if (mode !== undefined) chmodSync(tmp, mode)
  const real = realizedPath(abs)
  for (let attempt = 0; ; attempt++) {
    try {
      assertUnchanged(real)
      check?.()
      renameSync(tmp, abs)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? ''
      if (!RETRYABLE_RENAME.has(code)) throw err
      if (attempt >= RENAME_RETRIES) {
        throw new CliError(EXIT.file, `could not replace the locked output: ${abs}`, undefined, {
          reason: 'output_exists',
          suggestion: 'close the program locking the file and retry, or save to another --out path',
        })
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * 2 ** attempt)
    }
  }
}

export interface OutputOptions {
  /** used when `spec` is absent (edit in place, derived name) */
  fallback?: string
  /** the user passed --force: overwrite an existing output (never a file open in the app) */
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
  if (spec === '-')
    throw new CliError(EXIT.usage, '--out needs a file name, not -', undefined, {
      reason: 'invalid_argument',
    })
  const abs = spec ? absolutePath(spec, ctx) : opts.fallback
  if (!abs) throw new CliError(EXIT.usage, 'missing --out <path>', undefined, MISSING)
  assertAllowed(abs, ctx.env, 'write')
  if (landsOnInput(abs)) throw overInput(abs)
  if (opts.fresh === 'required' && existsSync(abs))
    throw new CliError(EXIT.file, `output exists: ${abs}; choose a new --out path`, undefined, {
      reason: 'output_exists',
    })
  const exists = existsSync(abs)
  if (opts.fresh && !opts.force && exists) throw outputExists(abs)
  // checked again when the bytes are written (writeOutput): nothing may have appeared there
  if (!exists && !opts.force) writes.getStore()?.creates.add(abs)
  try {
    mkdirSync(dirname(abs), { recursive: true })
  } catch (err) {
    throw writeRefused(err, abs)
  }
  return abs
}

const overInput = (abs: string) =>
  new CliError(EXIT.file, `${abs} is an input of this command; not written over`, undefined, {
    reason: 'invalid_argument',
    suggestion: 'choose another --out',
  })

const outputExists = (abs: string) =>
  new CliError(EXIT.file, `output exists: ${abs} (use --force to overwrite)`, undefined, {
    reason: 'output_exists',
    suggestion: 'pass --force to overwrite, or choose another --out',
  })

/**
 * One command's writes: the outputs `resolveOutput` found missing, which `writeOutput`
 * creates only while they are still missing (two callers creating one file: the second is
 * refused), and every file written, the only files an HTTP client gets a download link for
 * (mcp/remote.ts, attachOutputs).
 */
const writes = new AsyncLocalStorage<{
  creates: Set<string>
  written: Set<string>
  /** files no output may replace (`guardInputs`) */
  inputs: Set<string>
}>()

/** from here on the command writes over none of `paths`, with --force neither */
export const guardInputs = (paths: readonly string[]): void =>
  paths.forEach((path) => writes.getStore()?.inputs.add(path))

/** whether writing `abs` would replace a guarded input, by its name or through a link */
export const landsOnInput = (abs: string): boolean =>
  existsSync(abs) && [...(writes.getStore()?.inputs ?? [])].some((input) => sameFile(input, abs))

/** `run` as one command; `written` collects its files (by default the enclosing request's). */
export function withWrites<T>(
  run: () => Promise<T>,
  written: Set<string> = writes.getStore()?.written ?? new Set(),
): Promise<T> {
  return writes.run({ creates: new Set(), written, inputs: new Set() }, () => withReads(run))
}

/** Whether the command wrote a file. */
export const hasWritten = () => !!writes.getStore()?.written.size

/** files another thread wrote for this command (the batch's worker pool, convert-pool.ts) */
export function noteWritten(paths: readonly string[]): void {
  const scope = writes.getStore()
  for (const path of paths) scope?.written.add(path)
}

/** The bytes `readInput` gives by path instead of the files', inside one request's `run` only
 * (withHeldInput): a concurrent MCP call never sees them. */
const heldInput = new AsyncLocalStorage<{
  files: Map<string, Uint8Array>
  encrypt?: (plain: Uint8Array) => Promise<Uint8Array>
}>()

/**
 * `run` with `readInput(abs)` giving `bytes`: a decrypted input that is never written to disk.
 * With `encrypt`, the Office files `run` writes are encrypted with it.
 */
export function withHeldInput<T>(
  abs: string,
  bytes: Uint8Array,
  run: () => Promise<T>,
  encrypt?: (plain: Uint8Array) => Promise<Uint8Array>,
): Promise<T> {
  return heldInput.run({ files: new Map([[abs, bytes]]), encrypt }, run)
}

/** A temporary copy for readers that take a path; one of a decrypted input stays in memory. */
export function writeCopy(abs: string, bytes: Uint8Array): void {
  const held = heldInput.getStore()
  if (held) held.files.set(abs, bytes)
  else writeOutput(abs, bytes)
}

/** The decrypted bytes this request holds for the file at `abs`. */
export const heldBytes = (abs: string) => heldInput.getStore()?.files.get(abs)

export function readInput(abs: string): Uint8Array {
  const held = heldBytes(abs)
  if (held) return held
  const buf = readFileSync(abs)
  noteRead(abs, buf)
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}

/** whether two paths name one existing file: a link, or another case on a case-insensitive volume */
export function sameFile(a: string, b: string): boolean {
  const x = statSync(a, { throwIfNoEntry: false })
  const y = statSync(b, { throwIfNoEntry: false })
  return !!x && !!y && x.dev === y.dev && x.ino === y.ino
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
