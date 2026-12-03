// SPDX-License-Identifier: Apache-2.0
/**
 * `design pack <folder> <file.glad>` and `design unpack <file.glad> <folder>` (docs/spec/ai.md,
 * The folder form): a `.glad` folder zipped as GladOffice zips it, and a package's entries
 * written as a folder. The document is read with the real reader first; a broken one is
 * refused and nothing is written.
 */
import { existsSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { packPackage, unpackPackage } from '@gladoffice/platform/package-folder'
import { isGladPackage } from '@gladoffice/platform/zip-head'
import { flagBool, type ParsedArgs } from '../args'
import { gladListedEntries, parseDesign, readFolderEntries } from '../formats/design'
import {
  absolutePath,
  assertAllowed,
  isEmptyFolder,
  isGladFolder,
  readInput,
  resolveInput,
  resolveOutput,
  writeChecked,
} from '../fs'
import { GLAD_LIMITS, writePackageFolder } from '../package-folder'
import type { CommandContext } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'

const missing = (what: string) =>
  new CliError(EXIT.usage, `missing ${what} argument`, undefined, {
    reason: 'missing_argument',
    suggestion: 'run `gladoffice help design`',
  })

export async function pack(
  folder: string | undefined,
  out: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  if (!folder) throw missing('<folder>')
  if (!out) throw missing('<file.glad>')
  const path = assertAllowed(absolutePath(folder, ctx), ctx.env, 'read')
  if (!isGladFolder(path))
    throw new CliError(
      EXIT.file,
      `${path} is not a .glad folder: it has no mimetype file naming the package`,
      undefined,
      { reason: 'invalid_file', suggestion: 'pack the folder that holds the mimetype file' },
    )
  resolveInput(path, ctx)
  const entries = await readFolderEntries(path)
  const doc = await parseDesign(entries, path)
  const output = resolveOutput(out, ctx, { force: flagBool(args, 'force'), fresh: true })
  await writeChecked(output, packPackage(entries))
  return {
    summary: `packed ${basename(path)} into ${basename(output)} (${doc.pages.length} page(s))`,
    outputPath: output,
    detail: { entries: Object.keys(entries).length, pages: doc.pages.length },
  }
}

export async function unpack(
  file: string | undefined,
  folder: string | undefined,
  ctx: CommandContext,
): Promise<CommandResult> {
  if (!file) throw missing('<file.glad>')
  if (!folder) throw missing('<folder>')
  const path = resolveInput(file, ctx)
  let entries
  try {
    const bytes = readInput(path)
    if (!isGladPackage(bytes)) throw new Error('not a GladOffice package')
    entries = unpackPackage(bytes)
  } catch (err) {
    throw new CliError(
      EXIT.file,
      `${path} is not a valid .glad design: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      { reason: 'invalid_file' },
    )
  }
  const doc = await parseDesign(entries, path)
  const output = resolveOutput(folder, ctx)
  const update = isGladFolder(output)
  if (existsSync(output) && !update && !isEmptyFolder(output))
    throw new CliError(
      EXIT.file,
      `${output} ${statSync(output).isDirectory() ? 'is a folder that holds other files' : 'is a file'}: unpack writes into a new or empty folder, or a .glad folder`,
      undefined,
      { reason: 'output_exists', suggestion: 'choose a new folder' },
    )
  await writePackageFolder(output, entries, GLAD_LIMITS, gladListedEntries)
  return {
    summary: `${update ? 'updated' : 'unpacked into'} ${basename(output)} (${doc.pages.length} page(s))`,
    outputPath: output,
    detail: { entries: Object.keys(entries).length, pages: doc.pages.length, updated: update },
  }
}
