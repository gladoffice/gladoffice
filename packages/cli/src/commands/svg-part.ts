// SPDX-License-Identifier: Apache-2.0
/**
 * `svg export --ids` and `--artboards` (docs/spec/svg-editor.md, Export of a part): the SVG
 * editor's own cropping, as the Export dialog's Area. Loaded on first use.
 */
import { basename, dirname, extname, join } from 'node:path'
import { artboardsOf, artboardStems, partOf, stillAt } from '@gladoffice/svg/io/export-part'
import type { Project } from '@gladoffice/svg/model/types'
import type { ParsedArgs } from '../args'
import { SVG_EXPORT_EXTENSIONS, type SvgExportFormat } from '../formats/svg-export'
import { svgTextOutlines } from '../formats/svg-fonts'
import { writeFrames } from '../formats/svg-media'
import { extension, resolveOutput, writeChecked } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'

const STILL: readonly SvgExportFormat[] = ['png', 'webp', 'pdf', 'optimized']

function checkStill(format: SvgExportFormat, flag: string): void {
  if (!STILL.includes(format))
    throw new CliError(EXIT.usage, `${flag} is for a still picture, not ${format}`, undefined, {
      reason: 'invalid_argument',
      suggestion: `use ${flag} with ${STILL.join(', ')}`,
    })
}

/** The layers `ids` at `time` as a drawing of their own; one artboard, what it shows. */
export async function drawingPart(
  project: Project,
  ids: string[],
  format: SvgExportFormat,
  time: number,
  env: NodeJS.ProcessEnv,
): Promise<Project> {
  checkStill(format, '--ids')
  const unknown = ids.filter((id) => !project.nodes[id])
  if (unknown.length || !ids.length)
    throw new CliError(
      EXIT.usage,
      `--ids: no layer ${unknown.join(', ')}`.trim(),
      { unknown },
      {
        reason: 'target_not_found',
        suggestion: 'run `gladoffice svg read <file>` for the layer ids',
      },
    )
  const { outlines } = await svgTextOutlines(project, env)
  const part = partOf(stillAt(project, time), ids, outlines)
  if (part) return part
  throw new CliError(EXIT.usage, `${ids.join(', ')}: nothing of it is drawn`, undefined, {
    reason: 'invalid_argument',
    suggestion: 'choose layers that are visible',
  })
}

/** Every artboard under its own name, into a ZIP or a folder; `one` exports a single one. */
export async function exportArtboards(
  path: string,
  project: Project,
  out: string,
  format: SvgExportFormat,
  { args, ctx, force }: { args: ParsedArgs; ctx: CommandContext; force: boolean },
  one: (
    args: ParsedArgs,
    write: (path: string, bytes: Uint8Array) => Promise<unknown>,
  ) => Promise<CommandResult>,
): Promise<CommandResult> {
  checkStill(format, '--artboards')
  const boards = artboardsOf(project)
  if (!boards.length)
    throw new CliError(EXIT.usage, `${basename(path)} has no artboards`, undefined, {
      reason: 'target_not_found',
      suggestion: 'export layers with --ids, or make an artboard with addRect {"artboard": true}',
    })
  const zipped = extension(out) === 'zip'
  const output = resolveOutput(out, ctx, { force: force || !zipped, fresh: true })
  const { zipSync } = await import('fflate')
  const names = artboardStems(boards).map((stem) => `${stem}.${SVG_EXPORT_EXTENSIONS[format]}`)
  const files: Record<string, Uint8Array> = {}
  for (const [index, name] of names.entries()) {
    const { artboards: _all, ...flags } = args.flags
    // named beside the output only for the path rules; the bytes go into the ZIP
    const beside = join(dirname(output), `artboard-${index + 1}${extname(name)}`)
    const asked: ParsedArgs['flags'] = {
      ...flags,
      format,
      ids: boards[index]!.id,
      out: beside,
      force: true,
    }
    await one({ ...args, flags: asked }, async (_path, bytes) => (files[name] = bytes))
  }
  const zip = zipSync(files)
  if (zipped) await writeChecked(output, zip)
  else await writeFrames(output, zip, force, /./)
  return {
    summary: `exported ${names.length} artboard${names.length === 1 ? '' : 's'} of ${basename(path)} as ${format} to ${basename(output)}`,
    outputPath: output,
    detail: {
      format,
      artboards: boards.map(({ id, name, width, height }, index) => ({
        id,
        name,
        width,
        height,
        file: names[index],
      })),
    },
  }
}
