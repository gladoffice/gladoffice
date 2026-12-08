// SPDX-License-Identifier: Apache-2.0
/**
 * `audio pack <folder> <file.gladaudio>` and `audio unpack <file.gladaudio> <folder>`
 * (docs/format/gladaudio.md, Interop): a project's folder zipped as GladOffice zips it, and
 * a project's entries written as a folder. The project is read with the real reader first
 * (its sounds are not decoded); a broken one is refused and nothing is written.
 */
import { existsSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { readProject, type ProjectEntries } from '@gladoffice/audio-core/project'
import { packPackage } from '@gladoffice/platform/package-folder'
import { flagBool, type ParsedArgs } from '../args'
import { projectEntries, projectError } from '../formats/audio-project'
import {
  absolutePath,
  assertAllowed,
  isEmptyFolder,
  realizedPath,
  resolveInput,
  resolveOutput,
  writeChecked,
} from '../fs'
import { writePackageFolder } from '../package-folder'
import type { CommandContext } from '../registry'
import { packageForm } from '../sniff'
import { CliError, EXIT, type CommandResult } from '../result'

const missing = (what: string) =>
  new CliError(EXIT.usage, `missing ${what} argument`, undefined, {
    reason: 'missing_argument',
    suggestion: 'run `gladoffice help audio`',
  })

/**
 * The project checked by the strict reader: its track count. A folder's entries are already
 * only what GladOffice owns (docs/format/gladaudio.md, The package). A newer minor's is
 * refused: its entries this version does not know would not be carried over.
 */
async function checked(entries: ProjectEntries, path: string): Promise<number> {
  let read: Awaited<ReturnType<typeof readProject>>
  try {
    read = await readProject(entries)
  } catch (err) {
    throw projectError(err, path) ?? err
  }
  if (read.newer)
    throw new CliError(
      EXIT.file,
      `${basename(path)} was made by a newer GladOffice and is read-only: pack and unpack would lose what this version does not know`,
      undefined,
      { reason: 'invalid_file', suggestion: 'update GladOffice to pack or unpack it' },
    )
  return read.project.tracks.length
}

export async function pack(
  folder: string | undefined,
  out: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  if (!folder) throw missing('<folder>')
  if (!out) throw missing('<file.gladaudio>')
  const path = assertAllowed(absolutePath(folder, ctx), ctx.env, 'read')
  if (packageForm(path, 'gladaudio') !== 'folder')
    throw new CliError(
      EXIT.file,
      `${path} is not a .gladaudio folder: it has no mimetype file naming the package`,
      undefined,
      { reason: 'invalid_file', suggestion: 'pack the folder that holds the mimetype file' },
    )
  resolveInput(path, ctx)
  const entries = await projectEntries(path, 'folder')
  const tracks = await checked(entries, path)
  const output = resolveOutput(out, ctx, { force: flagBool(args, 'force'), fresh: true })
  await writeChecked(output, packPackage(entries))
  return {
    summary: `packed ${basename(path)} into ${basename(output)} (${tracks} track(s))`,
    outputPath: output,
    detail: { entries: entries.size, tracks },
  }
}

export async function unpack(
  file: string | undefined,
  folder: string | undefined,
  ctx: CommandContext,
): Promise<CommandResult> {
  if (!file) throw missing('<file.gladaudio>')
  if (!folder) throw missing('<folder>')
  const path = resolveInput(file, ctx)
  const entries = await projectEntries(path, 'zip')
  const tracks = await checked(entries, path)
  const output = resolveOutput(folder, ctx)
  const update = packageForm(output, 'gladaudio') === 'folder'
  if (existsSync(output) && !update && !isEmptyFolder(output))
    throw new CliError(
      EXIT.file,
      `${output} ${statSync(output).isDirectory() ? 'is a folder that holds other files' : 'is a file'}: unpack writes into a new or empty folder, or a .gladaudio folder`,
      undefined,
      { reason: 'output_exists', suggestion: 'choose a new folder' },
    )
  const { written } = await writePackageFolder(output, entries)
  return {
    summary: `${update ? 'updated' : 'unpacked into'} ${basename(output)} (${tracks} track(s))`,
    outputPath: output,
    // as paths: an HTTP client gets a download link for each (mcp/remote.ts, attachOutputs)
    detail: {
      entries: entries.size,
      tracks,
      updated: update,
      // the real path the writer recorded, so a link survives a symlinked folder
      files: written.map((name) => join(realizedPath(output), ...name.split('/'))),
    },
  }
}
