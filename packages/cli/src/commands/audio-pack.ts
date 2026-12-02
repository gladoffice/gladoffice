// SPDX-License-Identifier: Apache-2.0
/**
 * `audio pack <folder> <file.gladaudio>` and `audio unpack <file.gladaudio> <folder>`
 * (docs/format/gladaudio.md, Interop): a project's folder zipped as GladOffice zips it, and
 * a project's entries written as a folder. The project is read with the real reader first
 * (its sounds are not decoded); a broken one is refused and nothing is written.
 */
import { existsSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { readProject, type ProjectEntries } from '@gladoffice/audio-core/project'
import { packPackage } from '@gladoffice/platform/package-folder'
import { flagBool, type ParsedArgs } from '../args'
import { projectEntries, projectError, refuseNewerTarget } from '../formats/audio-project'
import {
  absolutePath,
  assertAllowed,
  isEmptyFolder,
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
 * The project checked by the strict reader: its track count, and the entries a ZIP holds. A
 * folder's own files beside a project of this version (a note) stay out of the ZIP, whose
 * reader would refuse them (docs/format/gladaudio.md, The package).
 */
async function checked(
  entries: ProjectEntries,
  path: string,
  folder = false,
): Promise<{ tracks: number; entries: ProjectEntries }> {
  try {
    const pkg = await readProject(entries, { folder })
    const kept =
      folder && !pkg.newer
        ? new Map(
            [...entries].filter(
              ([name]) =>
                name === 'mimetype' || name === 'project.json' || name.startsWith('media/'),
            ),
          )
        : entries
    return { tracks: pkg.project.tracks.length, entries: kept }
  } catch (err) {
    throw projectError(err, path) ?? err
  }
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
  const { tracks, entries } = await checked(await projectEntries(path, 'folder'), path, true)
  const output = resolveOutput(out, ctx, { force: flagBool(args, 'force'), fresh: true })
  refuseNewerTarget(output)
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
  const { tracks, entries } = await checked(await projectEntries(path, 'zip'), path)
  const output = resolveOutput(folder, ctx)
  refuseNewerTarget(output)
  const update = packageForm(output, 'gladaudio') === 'folder'
  if (existsSync(output) && !update && !isEmptyFolder(output))
    throw new CliError(
      EXIT.file,
      `${output} ${statSync(output).isDirectory() ? 'is a folder that holds other files' : 'is a file'}: unpack writes into a new or empty folder, or a .gladaudio folder`,
      undefined,
      { reason: 'output_exists', suggestion: 'choose a new folder' },
    )
  await writePackageFolder(output, entries)
  return {
    summary: `${update ? 'updated' : 'unpacked into'} ${basename(output)} (${tracks} track(s))`,
    outputPath: output,
    detail: { entries: entries.size, tracks, updated: update },
  }
}
