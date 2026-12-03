// SPDX-License-Identifier: Apache-2.0
import { basename, extname } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import {
  applySvgOps,
  assertNotOverNewerDrawing,
  describeSvgObject,
  drawingFile,
  drawingSummary,
  newChecks,
  newDrawing,
  openDrawing,
  svgChanges,
  UnknownIdError,
  withInfoOps,
  type OpenedDrawing,
  type SvgProject,
} from '../formats/svg'
import { withoutDocInfo } from '../formats/doc-info'
import { extension, readInput, resolveInput, resolveOutput, writeChecked } from '../fs'
import { findBrowser } from '../formats/diagrams'
import { opFailure, opSuggestion } from '../op-errors'
import { runApplyBatch } from '../batch'
import { aliasedDetail, canonicalOps, parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult, unavailable, BROWSER_INSTALL_HINT } from '../result'
import {
  SVG_EXPORT_EXTENSIONS,
  SVG_EXPORT_FORMATS,
  WEBP_QUALITY,
  WEBP_QUALITY_STEPS,
  browserFrameRasterizer,
  exportSize,
  firstThatFits,
  frameMarkup,
  qualityName,
  type FrameRasterizer,
  type SvgExportFormat,
} from '../formats/svg-export'

const VERBS = ['read', 'apply', 'create', 'export']

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  switch (verb) {
    case 'read':
      return read(file, args, ctx)
    case 'apply':
      return apply(file, args, ctx)
    case 'create':
      return create(args, ctx)
    case 'export':
      return exportFile(file, args, ctx)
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
  // the drawing's Info (svg-editor.md, File format, Info)
  if (drawing.project.info) outline = { ...outline, info: drawing.project.info }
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
    const f = opFailure(result.failure)
    throw new CliError(
      EXIT.usage,
      `op ${f.index} (${f.op}) rejected: ${f.message}`,
      {
        failures: [f],
        batch: { total: ops.length, applied: 0, failed: 1, skipped: ops.length - f.index - 1 },
      },
      { reason: f.code, suggestion: opSuggestion(f, 'svg') },
    )
  }
  return {
    project: result.project,
    created: result.records.flatMap((record) => record.created ?? []),
    warnings: result.records.flatMap((record) => record.warnings ?? []),
  }
}

async function apply(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, drawing } = await load(file, ctx)
  const { text, source } = readOpsInput(args, ctx)
  const { ops, aliased } = await canonicalOps(parseOpsArray(text, source), 'svg')
  const {
    outcome: result,
    applied,
    done,
  } = await runApplyBatch(
    args,
    ops,
    // setDocumentInfo is the drawing's info, set below (doc-info.ts)
    (some) =>
      withoutDocInfo(
        some,
        async (rest) => {
          const r = await applySvgOps(drawing.project, rest)
          return 'failure' in r ? { failure: r.failure } : { ok: r }
        },
        'common',
      ),
    (f) => opSuggestion(f, 'svg'),
  )
  const project = withInfoOps(result.project, ops)
  const created = result.records.flatMap((record) => record.created ?? [])
  const warnings = result.records.flatMap((record) => record.warnings ?? [])
  const checks = newChecks(drawing.project, project)
  const detail = {
    ops: ops.length,
    ...aliasedDetail(aliased),
    ...(created.length ? { created } : {}),
    ...(checks.length ? { checks } : {}),
    changes: svgChanges(drawing.project, project),
    ...(project.info !== result.project.info ? { info: project.info ?? {} } : {}),
    ...(drawing.fromMetadata ? {} : { imported: true }),
  }
  const warned = warnings.length ? { warnings } : {}
  if (flagBool(args, 'dry-run'))
    return done({
      summary: `dry run: ${applied} op(s) validated, nothing written`,
      detail,
      ...warned,
    })
  const out = flagString(args, 'out')
  const output = resolveOutput(out, ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: out !== undefined,
  })
  svgPath(output, 'a drawing is saved as .svg')
  assertNotOverNewerDrawing(drawing, path, output)
  await writeChecked(output, await drawingFile(project))
  return done({
    summary: `applied ${applied} op(s) to ${basename(output)}${created.length ? `; created ${created.join(', ')}` : ''}`,
    outputPath: output,
    detail: { ...detail, hint: 'run `gladoffice svg read` to confirm' },
    ...warned,
  })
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
      hint: 'read `gladoffice guide svg`, then `gladoffice svg apply`',
    },
  }
}

/**
 * `svg export` (docs/spec/svg-editor.md, Samples, (f)): one frame as PNG or WebP, or the
 * animation as Lottie JSON or dotLottie. `rasterizer` is the test's seam for the browser.
 */
export async function exportFile(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
  rasterizer: () => FrameRasterizer | null = () =>
    browserFrameRasterizer(() => findBrowser(ctx.env)),
): Promise<CommandResult> {
  const format = flagString(args, 'format') as SvgExportFormat | undefined
  if (!format || !SVG_EXPORT_FORMATS.includes(format))
    throw new CliError(
      EXIT.usage,
      `--format must be ${SVG_EXPORT_FORMATS.join(', ')}`,
      { supported: [...SVG_EXPORT_FORMATS] },
      { reason: format ? 'invalid_argument' : 'missing_argument' },
    )
  const out = flagString(args, 'out')
  if (!out)
    throw new CliError(EXIT.usage, 'missing --out <file>', undefined, {
      reason: 'missing_argument',
      suggestion: `name the output, such as --out frame.${SVG_EXPORT_EXTENSIONS[format]}`,
    })
  const wanted = SVG_EXPORT_EXTENSIONS[format]
  // frames: a folder, or the dialog's ZIP
  if (format !== 'frames' && extension(out) !== wanted)
    throw new CliError(
      EXIT.usage,
      `${basename(out)}: a ${format} export is a .${wanted} file`,
      undefined,
      { reason: 'invalid_argument', suggestion: `name the output *.${wanted}` },
    )
  const time = numberFlag(args, 'time', 0) ?? 0
  const width = numberFlag(args, 'width', 1)
  const height = numberFlag(args, 'height', 1)
  const scale = numberFlag(args, 'scale', 0)
  if ([width, height, scale].filter((n) => n !== undefined).length > 1)
    throw new CliError(EXIT.usage, 'give one of --width, --height and --scale', undefined, {
      reason: 'invalid_argument',
    })
  if (scale !== undefined && !(scale > 0 && scale <= 4))
    throw new CliError(EXIT.usage, '--scale must be more than 0 and at most 4', undefined, {
      reason: 'invalid_argument',
    })
  const maxBytes = numberFlag(args, 'max-bytes', 1)
  const background = flagString(args, 'background')
  if (background !== undefined && background !== 'none' && !/^#[\da-f]{6}$/i.test(background))
    throw new CliError(EXIT.usage, '--background must be #rrggbb or none', undefined, {
      reason: 'invalid_argument',
    })
  const fps = numberFlag(args, 'fps', 1)
  if (fps !== undefined && !(Number.isInteger(fps) && fps <= 120))
    throw new CliError(EXIT.usage, '--fps must be a whole number from 1 to 120', undefined, {
      reason: 'invalid_argument',
    })
  const { path, drawing } = await load(file, ctx)
  const folder = format === 'frames' && extension(out) !== 'zip'
  const force = flagBool(args, 'force')
  const output = resolveOutput(out, ctx, { force: force || folder, fresh: true })
  const project = drawing.project
  if (format === 'pdf') {
    const { pdfFile } = await import('../formats/svg-media')
    const { bytes, warnings } = await pdfFile(project, time, ctx.env)
    for (const warning of warnings) ctx.warn(warning)
    await writeChecked(output, bytes)
    return {
      summary: `exported ${basename(path)} at ${time} ms as a ${project.width}×${project.height} px vector PDF to ${basename(output)} (${bytes.length} bytes)`,
      outputPath: output,
      detail: {
        format,
        time,
        // the page: the artboard in points (1 px = 0.75 pt)
        pagePt: { width: project.width * 0.75, height: project.height * 0.75 },
        bytes: bytes.length,
      },
    }
  }
  if (format === 'gif' || format === 'mp4' || format === 'webm' || format === 'frames') {
    const { mediaFile, writeFrames } = await import('../formats/svg-media')
    const size = exportSize(project, { width, height, scale })
    const made = await mediaFile(
      project,
      { format, scale: size.width / project.width, fps: fps ?? project.fps, background },
      ctx.env,
      () => findBrowser(ctx.env),
    )
    for (const warning of made.warnings) ctx.warn(warning)
    let written = output
    let files: number | undefined
    if (folder) files = await writeFrames(output, made.bytes, force)
    else {
      // a video the browser wrote as WebM is written beside the asked name
      if (made.extension !== wanted)
        written = `${output.slice(0, -extname(output).length)}.${made.extension}`
      await writeChecked(written, made.bytes)
    }
    return {
      summary: `exported ${basename(path)} as ${format === 'frames' ? `${files ?? 'a ZIP of'} PNG frames` : made.extension.toUpperCase()} at ${size.width}×${size.height} px to ${basename(written)}${files === undefined ? ` (${made.bytes.length} bytes)` : ''}`,
      outputPath: written,
      detail: {
        format,
        width: size.width,
        height: size.height,
        fps: fps ?? project.fps,
        duration: project.duration,
        ...(files === undefined ? { bytes: made.bytes.length } : { files }),
      },
    }
  }
  if (format === 'optimized') {
    const { optimizedFile } = await import('../formats/svg-export')
    const bytes = await optimizedFile(project, flagString(args, 'svgo'), ctx.cwd)
    await writeChecked(output, bytes)
    return {
      summary: `exported ${basename(path)} as an optimized SVG to ${basename(output)} (${bytes.length} bytes)`,
      outputPath: output,
      detail: { format, bytes: bytes.length },
    }
  }
  if (format === 'lottie' || format === 'dotlottie') {
    // the app's headless export: its file name, JSON and dotLottie id (svg-editor.md, (f))
    const { exportSvgAs } = await import('@gladoffice/svg/io/headless-export')
    const { bytes, warnings = [] } = await exportSvgAs(project, format, {
      name: basename(path).replace(/\.svg$/i, ''),
      t: (key) => key,
    })
    // what the Lottie subset left out, as result warnings; the file is still written
    for (const message of warnings) ctx.warn({ code: 'lottie_export', message })
    await writeChecked(output, bytes)
    return {
      summary: `exported ${basename(path)} as ${format} to ${basename(output)}${warnings.length ? ` with ${warnings.length} warning(s)` : ''}`,
      outputPath: output,
      detail: { format, warnings: warnings.length },
    }
  }
  const draw = rasterizer()
  if (!draw)
    throw unavailable(
      `exporting ${format} needs Chrome, Chromium or Edge, and none was found`,
      'browser',
      {
        suggestion: 'install Chrome or Chromium, or export lottie or dotlottie',
        install_hint: BROWSER_INSTALL_HINT,
      },
    )
  const size = exportSize(project, { width, height, scale })
  const svg = await frameMarkup(project, time, background)
  // with a cap a WebP steps its quality down, then tries lossless (Samples, (e))
  const qualities =
    format === 'webp' && maxBytes !== undefined ? [...WEBP_QUALITY_STEPS] : [WEBP_QUALITY]
  const encodings = await draw(svg, size.width, size.height, `image/${format}`, qualities).catch(
    (err: unknown) => {
      throw new CliError(
        EXIT.conversion,
        `${basename(path)}: the frame could not be drawn (${err instanceof Error ? err.message : String(err)})`,
        undefined,
        { reason: 'conversion_failed' },
      )
    },
  )
  const fit = firstThatFits(encodings, maxBytes)
  if (!fit) {
    const smallest = Math.min(...encodings.map((bytes) => bytes.length))
    throw new CliError(
      EXIT.conversion,
      `${basename(output)}: ${smallest} bytes at the smallest, more than --max-bytes ${maxBytes}; nothing was written`,
      { smallest, maxBytes },
      {
        reason: 'resource_limit',
        suggestion: 'simplify the drawing, export it smaller, or raise --max-bytes',
      },
    )
  }
  await writeChecked(output, fit.bytes)
  const quality = format === 'webp' ? { quality: qualityName(qualities[fit.index]!) } : {}
  return {
    summary: `exported ${basename(path)} at ${time} ms as a ${size.width}×${size.height} ${format.toUpperCase()} to ${basename(output)} (${fit.bytes.length} bytes)`,
    outputPath: output,
    detail: {
      format,
      time,
      width: size.width,
      height: size.height,
      bytes: fit.bytes.length,
      ...quality,
    },
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const SVG_WARNING_CODES = ['lottie_export', 'svg_import'] as const
