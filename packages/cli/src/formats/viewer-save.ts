// SPDX-License-Identifier: Apache-2.0
/**
 * `archive read --out` and `email read --out` (docs/spec/viewers.md, AI › CLI and MCP): the
 * viewers' Extract and Save of an attachment, writing the file's own parts to disk with the
 * archive viewer's extractor (`extractTo`, names sanitized). Every file goes through the
 * CLI's one write (`writeOutput`): it lands inside --out after links are resolved, under a
 * name no other file of the same run took, never over the source; loaded only with --out.
 */
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { Entry } from '@gladoffice/viewer-archive/archive'
import type { Folder } from '@gladoffice/viewer-archive/extract'
import {
  absolutePath,
  isEmptyFolder,
  MISSING,
  preflightWrite,
  realizedPath,
  resolveOutput,
  sameFile,
  writeOutput,
} from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'

/** one extraction: its folder (a real path), its source, the names it took, the files written */
interface Run {
  root: string
  source: string
  ctx: CommandContext
  force: boolean
  taken: Set<string>
  files: string[]
}

const outside = (path: string) =>
  new CliError(EXIT.file, `refusing to write outside the --out folder: ${path}`, undefined, {
    reason: 'outside_allowed_roots',
    suggestion: 'extract into a folder without links that lead elsewhere',
  })

const overSource = (path: string) =>
  new CliError(EXIT.file, `refusing to write over the file being read: ${path}`, undefined, {
    reason: 'output_exists',
    suggestion: 'choose another --out',
  })

/** `path` with links resolved, refused unless it is inside the run's folder */
function inside(run: Run, path: string): string {
  const real = realizedPath(path)
  const rel = relative(run.root, real)
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw outside(path)
  return real
}

/** `name` in `dir`, or `name (2)`, `name (3)`… when this run already wrote that name */
function reserve(run: Run, dir: string, name: string): string {
  let unique = name
  for (let n = 2; run.taken.has(join(dir, unique).toLowerCase()); n++)
    unique = name.replace(/(\.[^.]*)?$/, ` (${n})$1`)
  run.taken.add(join(dir, unique).toLowerCase())
  return unique
}

/** one file through the CLI's write: checked, created only if still missing unless --force */
async function writeFile(run: Run, path: string, bytes: Uint8Array): Promise<void> {
  // by identity, not by name: a link or another case on a case-insensitive volume is the source too
  if (sameFile(path, run.source)) throw overSource(path)
  const file = resolveOutput(path, run.ctx, { force: run.force, fresh: true })
  await preflightWrite(file, { env: run.ctx.env })
  writeOutput(file, bytes)
  run.files.push(file)
}

/** a folder of the run as the extractor's directory handle */
function diskFolder(run: Run, abs: string): Folder {
  return {
    async getDirectoryHandle(name) {
      const dir = join(abs, name)
      // an existing entry there must be a folder of this run's, never a link out of it
      if (existsSync(dir)) inside(run, dir)
      else mkdirSync(dir)
      return diskFolder(run, inside(run, dir))
    },
    async getFileHandle(name) {
      const path = join(abs, reserve(run, abs, name))
      inside(run, path)
      return {
        async createWritable() {
          return {
            write: (data: Uint8Array) => writeFile(run, path, data),
            async close() {},
          }
        },
      }
    },
  }
}

/** `out` as a folder to write into: new or empty, or any with --force, never a newer project */
async function outFolder(out: string, ctx: CommandContext, force: boolean): Promise<string> {
  if (!out) throw new CliError(EXIT.usage, 'missing --out <folder>', undefined, MISSING)
  const abs = absolutePath(out, ctx)
  resolveOutput(abs, ctx, { force, fresh: !isEmptyFolder(abs) })
  // the write guard of a folder: a project of a newer version is never written into
  if (existsSync(abs)) await preflightWrite(abs, { env: ctx.env })
  mkdirSync(abs, { recursive: true })
  return realpathSync(abs)
}

/**
 * every file of `entries` into the folder `out`; the ones that cannot be unpacked (blocked,
 * damaged, an unknown method) are named; `files` lists every file written
 */
export async function extractEntries(
  entries: Entry[],
  out: string,
  source: string,
  ctx: CommandContext,
  force: boolean,
): Promise<Record<string, unknown>> {
  const root = await outFolder(out, ctx, force)
  const run: Run = { root, source, ctx, force, taken: new Set(), files: [] }
  const { extractTo } = await import('@gladoffice/viewer-archive/extract')
  const { skipped, writeError } = await extractTo(diskFolder(run, root), entries)
  // the other files are written; a write that failed (the write guard's refusals among
  // them) still ends the command with its error
  if (writeError !== undefined) throw writeError
  if (skipped.length)
    ctx.warn({
      code: 'entries_skipped',
      message: `${skipped.length} entr${skipped.length === 1 ? 'y' : 'ies'} could not be unpacked and ${skipped.length === 1 ? 'was' : 'were'} left out: ${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? ', …' : ''}`,
    })
  return {
    out: root,
    written: run.files.length,
    files: run.files,
    ...(skipped.length ? { skipped } : {}),
  }
}

/** one entry's bytes, whatever its type, to the file `out` */
export async function extractEntry(
  entry: Entry,
  out: string,
  source: string,
  ctx: CommandContext,
  force: boolean,
): Promise<Record<string, unknown>> {
  if (entry.blocked)
    throw new CliError(
      EXIT.file,
      `${entry.path} is over the unpacking limits and is never unpacked`,
      undefined,
      { reason: 'resource_limit' },
    )
  if (!out) throw new CliError(EXIT.usage, 'missing --out <file>', undefined, MISSING)
  const path = absolutePath(out, ctx)
  let bytes: Uint8Array
  try {
    bytes = await entry.read()
  } catch {
    throw new CliError(
      EXIT.file,
      `${entry.path} cannot be unpacked: it is damaged or uses an unknown method`,
      undefined,
      {
        reason: 'invalid_file',
      },
    )
  }
  const run: Run = {
    root: realizedPath(dirname(path)),
    source,
    ctx,
    force,
    taken: new Set(),
    files: [],
  }
  await writeFile(run, path, bytes)
  return { out: run.files[0], written: 1, size: bytes.length, files: run.files }
}

/** every attachment as an entry named as the message names it (the extraction numbers a name that comes twice) */
export function attachmentEntries(attachments: { name: string; bytes: Uint8Array }[]): Entry[] {
  return attachments.map(({ name, bytes }, i) => ({
    path: basename(name.replace(/\\/g, '/')) || `attachment-${i + 1}`,
    dir: false,
    size: bytes.length,
    read: async () => bytes,
  }))
}
