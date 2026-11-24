// SPDX-License-Identifier: Apache-2.0
/**
 * `design pack <folder> <file.glad>` and `design unpack <file.glad> <folder>` (docs/spec/ai.md,
 * The folder form): a `.glad` folder zipped as GladOffice zips it, and a package's entries
 * written as a folder. The document is read with the real reader first; a broken one is
 * refused and nothing is written.
 */
import { existsSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { unzipGlad, writeGladFolder, zipGlad } from '@gladoffice/platform/glad-container'
import { flagBool, type ParsedArgs } from '../args'
import { parseDesign, readFolderEntries } from '../formats/design'
import {
  absolutePath,
  assertAllowed,
  isEmptyFolder,
  isGladFolder,
  readInput,
  realizedPath,
  resolveInput,
  resolveOutput,
  writeChecked,
} from '../fs'
import { nodeGladFolder } from '../glad-folder'
import { assertNotOpen } from '../open-files'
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
      { reason: 'invalid_file', suggestion: 'unpack a .glad with `gladoffice design unpack`' },
    )
  resolveInput(path, ctx)
  const entries = await readFolderEntries(path)
  const doc = await parseDesign(entries, path)
  const output = resolveOutput(out, ctx, { force: flagBool(args, 'force'), fresh: true })
  await writeChecked(output, zipGlad(entries))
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
    entries = unzipGlad(readInput(path))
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
  await assertNotOpen(realizedPath(output))
  await writeGladFolder(nodeGladFolder(output), entries)
  return {
    summary: `${update ? 'updated' : 'unpacked into'} ${basename(output)} (${doc.pages.length} page(s))`,
    outputPath: output,
    detail: { entries: Object.keys(entries).length, pages: doc.pages.length, updated: update },
  }
}
