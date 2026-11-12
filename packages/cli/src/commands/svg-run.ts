// SPDX-License-Identifier: Apache-2.0
import { basename, extname } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import {
  applySvgOps,
  describeSvgObject,
  drawingFile,
  drawingSummary,
  newDrawing,
  openDrawing,
  svgChanges,
  UnknownIdError,
  type OpenedDrawing,
  type SvgProject,
} from '../formats/svg'
import { extension, readInput, resolveInput, resolveOutput, writeChecked } from '../fs'
import { opSuggestion } from '../op-errors'
import { parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'

const VERBS = ['read', 'apply', 'create']

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  switch (verb) {
    case 'read':
      return read(file, args, ctx)
    case 'apply':
      return apply(file, args, ctx)
    case 'create':
      return create(args, ctx)
    default:
      throw new CliError(
        EXIT.usage,
        `expected "svg ${VERBS.join('|')}"`,
        { supported: VERBS },
        {
          reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
          suggestion: 'run `gladoffice help svg`',
        },
      )
  }
}

function svgPath(path: string, what: string): void {
  if (extension(path) !== 'svg')
    throw new CliError(EXIT.usage, `${basename(path)}: ${what}`, undefined, {
      reason: 'invalid_argument',
    })
}

async function load(
  file: string | undefined,
  ctx: CommandContext,
): Promise<{ path: string; drawing: OpenedDrawing }> {
  const path = resolveInput(file, ctx)
  svgPath(path, 'a drawing is an .svg file')
  const drawing = await openDrawing(readInput(path), path)
  // what the import of another tool's SVG left out, said once in the result
  for (const message of drawing.warnings.slice(0, 10)) ctx.warn({ code: 'svg_import', message })
  if (drawing.warnings.length > 10)
    ctx.warn({ code: 'svg_import', message: `and ${drawing.warnings.length - 10} more` })
  return { path, drawing }
}

function head(name: string, drawing: OpenedDrawing): string {
  const s = drawingSummary(drawing.project)
  return `${name}: ${s.width}×${s.height} px, ${s.layers} layer(s), ${s.bones} bone(s), ${s.tracks} track(s), ${s.duration} ms at ${s.fps} fps${drawing.fromMetadata ? '' : ' (imported: no editor model in the file)'}`
}

function numberFlag(args: ParsedArgs, name: string, min: number): number | undefined {
  const raw = flagString(args, name)
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (raw.trim() === '' || !Number.isFinite(n) || n < min)
    throw new CliError(EXIT.usage, `--${name} must be a number, ${min} or more`, undefined, {
      reason: 'invalid_argument',
    })
  return n
}

async function read(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, drawing } = await load(file, ctx)
  const idsFlag = flagString(args, 'ids')
  const ids = idsFlag
    ?.split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  const time = numberFlag(args, 'time', 0)
  let outline: Record<string, unknown>
  try {
    outline = describeSvgObject(drawing.project, {
      ...(ids?.length ? { ids } : {}),
      ...(time !== undefined ? { time } : {}),
    })
  } catch (err) {
    if (!(err instanceof UnknownIdError)) throw err
    throw new CliError(EXIT.usage, err.message, undefined, {
      reason: 'target_not_found',
      suggestion: 'run `gladoffice svg read <file>` for the layer ids',
    })
  }
  const summary = head(basename(path), drawing)
  // the outline is the human output; --json carries the same object as detail
  if (flagBool(args, 'json'))
    return { summary, detail: { ...outline, imported: !drawing.fromMetadata } }
  return { summary: `${summary}\n${JSON.stringify(outline)}` }
}

/** applies `ops`, or throws the shared op-batch error; nothing is written on a failure */
async function applyBatch(project: SvgProject, ops: unknown[]) {
  const result = await applySvgOps(project, ops)
  if ('failure' in result) {
    const f = result.failure
    throw new CliError(
      EXIT.usage,
      `op ${f.index} (${f.op}) rejected: ${f.error}`,
      {
        failures: [f],
        batch: { total: ops.length, applied: 0, failed: 1, skipped: ops.length - f.index - 1 },
      },
      { reason: f.reason, suggestion: opSuggestion(f, 'svg') },
    )
  }
  return {
    project: result.project,
    created: result.records.flatMap((record) => record.created ?? []),
  }
}

async function apply(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, drawing } = await load(file, ctx)
  const { text, source } = readOpsInput(args, ctx)
  const ops = parseOpsArray(text, source)
  const { project, created } = await applyBatch(drawing.project, ops)
  const detail = {
    ops: ops.length,
    ...(created.length ? { created } : {}),
    changes: svgChanges(drawing.project, project),
    ...(drawing.fromMetadata ? {} : { imported: true }),
  }
  if (flagBool(args, 'dry-run'))
    return { summary: `dry run: ${ops.length} op(s) validated, nothing written`, detail }
  const out = flagString(args, 'out')
  const output = resolveOutput(out, ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: out !== undefined,
  })
  svgPath(output, 'a drawing is saved as .svg')
  await writeChecked(output, await drawingFile(project))
  return {
    summary: `applied ${ops.length} op(s) to ${basename(output)}${created.length ? `; created ${created.join(', ')}` : ''}`,
    outputPath: output,
    detail: { ...detail, next: 'run `gladoffice svg read` to confirm' },
  }
}

async function create(args: ParsedArgs, ctx: CommandContext): Promise<CommandResult> {
  const width = numberFlag(args, 'width', 1)
  const height = numberFlag(args, 'height', 1)
  if (width === undefined || height === undefined)
    throw new CliError(EXIT.usage, 'missing --width <px> or --height <px>', undefined, {
      reason: 'missing_argument',
      suggestion:
        'give the artboard size, such as `gladoffice svg create --out drawing.svg --width 800 --height 600`',
    })
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
  })
  svgPath(output, 'a new drawing is an .svg')
  const background = flagString(args, 'background')
  // the artboard op checks the size and the colour as svg apply would
  const { project } = await applyBatch(newDrawing(), [
    { op: 'setArtboard', width, height, ...(background !== undefined ? { background } : {}) },
  ]).catch((err: unknown) => {
    if (!(err instanceof CliError)) throw err
    throw new CliError(
      EXIT.usage,
      err.message.replace(/^op 0 \(setArtboard\) rejected: /, ''),
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: 'give --width and --height in px and --background as #rrggbb',
      },
    )
  })
  const named = { ...project, name: basename(output, extname(output)) }
  await writeChecked(output, await drawingFile(named))
  return {
    summary: `created ${basename(output)} (${width}×${height} px, empty)`,
    outputPath: output,
    detail: {
      width,
      height,
      background: named.background,
      next: 'read `gladoffice guide svg`, then `gladoffice svg apply`',
    },
  }
}
