// SPDX-License-Identifier: Apache-2.0
import { basename, extname } from 'node:path'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { SVG_ASSET_CATEGORIES, SVG_ASSET_STYLES } from '@gladoffice/platform/library-search-tools'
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
  type OpenedDrawing,
  type SvgProject,
} from '../formats/svg'
import { isDocInfoOp } from '../formats/doc-info'
import { inlinePictureSources, PictureSourceError } from '../formats/pictures'
import {
  extension,
  isGladFolder,
  readInput,
  resolveInput,
  resolveInputPath,
  resolveOutput,
  writeChecked,
} from '../fs'
import { inPlaceOutput } from '../in-place-output'
import { svgAssetLibrary, type SvgAssetFiles } from '../resources'
import { findBrowser } from '../formats/diagrams'
import { pictureBrowser } from '../formats/image-browser'
import { svgScriptRunner } from '../formats/svg-record'
import { svgTracer } from '../formats/svg-trace'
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

const VERBS = ['read', 'apply', 'create', 'export', 'assets', 'insert-asset']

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
    case 'assets':
      return assets(args.positionals.slice(1).join(' '), args, ctx)
    case 'insert-asset':
      return insertAsset(file, args, ctx)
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
    throw new CliError(
      EXIT.usage,
      `--${name} must be a number${min > -Infinity ? `, ${min} or more` : ''}`,
      undefined,
      {
        reason: 'invalid_argument',
      },
    )
  return n
}

/** The layers `--ids` names; undefined without it. */
const idList = (args: ParsedArgs): string[] | undefined =>
  flagString(args, 'ids')
    ?.split(',')
    .map((id) => id.trim())
    .filter(Boolean)

async function read(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, drawing } = await load(file, ctx)
  const ids = idList(args)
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

/** an importLottie or importVector file that cannot be read: that op's rejection, so best-effort goes on */
class ImportFileError extends Error {
  constructor(
    readonly index: number,
    readonly op: string,
    message: string,
  ) {
    super(message)
  }
}

const FILE_OPS = new Set(['importLottie', 'importVector'])

// PDFium and the importer load only for a batch with an importVector
const readVectorPages = async (bytes: Uint8Array, name: string, pages: number[]) =>
  (await import('../formats/pdf-vector')).readVectorPages(bytes, name, pages)

/** an import op's file read in as a data URL, as the app puts an attached file in */
const inlineImportFiles = (ops: unknown[], ctx: CommandContext) =>
  ops.map((op, index) => {
    const { op: name, file } = (op ?? {}) as { op?: unknown; file?: unknown }
    if (typeof name !== 'string' || !FILE_OPS.has(name)) return op
    if (typeof file !== 'string' || file.startsWith('data:')) return op
    let bytes
    try {
      bytes = readInput(resolveInputPath(file, ctx))
    } catch (err) {
      throw new ImportFileError(index, name, err instanceof Error ? err.message : String(err))
    }
    return { ...(op as object), file: bytesToDataUrl(bytes, 'application/octet-stream') }
  })

/** applies `ops`, or throws the shared op-batch error; nothing is written on a failure */
async function applyBatch(project: SvgProject, ops: unknown[]) {
  const result = await applySvgOps(project, ops, undefined, readVectorPages)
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
  const { ops, aliased } = await canonicalOps(parseOpsArray(text, source, ctx.warn), 'svg')
  // traceImage decodes a JPEG or WebP picture in the local browser, started on first use
  const browser = pictureBrowser(ctx.env)
  const tracer = svgTracer(browser, ctx)
  const {
    outcome: result,
    applied,
    done,
  } = await runApplyBatch(
    args,
    ops,
    async (some) => {
      let r
      try {
        // an image href may name a picture file: embedded here, as design apply's src
        r = await applySvgOps(
          drawing.project,
          inlineImportFiles(inlinePictureSources(some, ctx, null, 'href'), ctx),
          tracer,
          readVectorPages,
          svgScriptRunner(ctx),
        )
      } catch (err) {
        if (!(err instanceof PictureSourceError || err instanceof ImportFileError)) throw err
        const { index, op, message } = err
        return { failure: { index, op, code: 'file_not_found' as const, message } }
      }
      return 'failure' in r ? { failure: r.failure } : { ok: r }
    },
    (f) => opSuggestion(f, 'svg'),
  ).finally(() => browser.close())
  const project = result.project
  const created = result.records.flatMap((record) => record.created ?? [])
  const warnings = result.records.flatMap((record) => record.warnings ?? [])
  const checks = newChecks(drawing.project, project)
  const detail = {
    ops: ops.length,
    ...aliasedDetail(aliased),
    ...(created.length ? { created } : {}),
    ...(checks.length ? { checks } : {}),
    changes: svgChanges(drawing.project, project),
    // the drawing's Info after a batch that set it (setDocumentInfo, svg-editor.md, Info)
    ...(ops.some(isDocInfoOp) ? { info: project.info ?? {} } : {}),
    ...(drawing.fromMetadata ? {} : { imported: true }),
  }
  const warned = warnings.length ? { warnings } : {}
  if (flagBool(args, 'dry-run'))
    return done({
      summary: `dry run: ${applied} op(s) validated, nothing written`,
      detail,
      ...warned,
    })
  const output = inPlaceOutput(args, ctx, path)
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
  /** where a still picture's bytes go (an artboard's, into the ZIP) */
  write: (path: string, bytes: Uint8Array) => Promise<unknown> = writeChecked,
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
  // an APNG is a .png to every viewer, as the Export dialog names it
  const wanted =
    format === 'apng' && extension(out) === 'png' ? 'png' : SVG_EXPORT_EXTENSIONS[format]
  const artboards = flagBool(args, 'artboards')
  // frames: a folder, or the dialog's ZIP
  if (format !== 'frames' && !artboards && extension(out) !== wanted)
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
  const ids = idList(args)
  if (artboards && ids)
    throw new CliError(EXIT.usage, 'give one of --ids and --artboards', undefined, {
      reason: 'invalid_argument',
    })
  if (artboards) {
    const { exportArtboards } = await import('./svg-part')
    return exportArtboards(
      path,
      drawing.project,
      out,
      format,
      { args, ctx, force: flagBool(args, 'force') },
      (one, write) => exportFile(file, one, ctx, rasterizer, write),
    )
  }
  const folder = format === 'frames' && extension(out) !== 'zip'
  const force = flagBool(args, 'force')
  const output = resolveOutput(out, ctx, { force: force || folder, fresh: true })
  const project = ids
    ? await (await import('./svg-part')).drawingPart(drawing.project, ids, format, time, ctx.env)
    : drawing.project
  if (format === 'pdf') {
    const { pdfFile } = await import('../formats/svg-media')
    const size = flagString(args, 'page-size')
    const { bytes, warnings, pagePt, exact } = await pdfFile(
      project,
      time,
      ctx.env,
      size === 'a4' || size === 'letter' ? { size, margin: 36 } : undefined,
    )
    for (const warning of warnings) ctx.warn(warning)
    if (!drawing.whole)
      ctx.warn({
        code: 'pdf_export',
        message:
          'the drawing has something the export reads differently (CSS geometry, letters placed one by one, a stylesheet on a gradient, an unknown colour), so the page may not look the same',
      })
    await write(output, bytes)
    return {
      summary: `exported ${basename(path)} at ${time} ms as a ${project.width}×${project.height} px vector PDF to ${basename(output)} (${bytes.length} bytes)`,
      outputPath: output,
      detail: {
        format,
        time,
        pagePt,
        exact: exact && drawing.whole,
        whole: drawing.whole,
        bytes: bytes.length,
      },
    }
  }
  if (
    format === 'gif' ||
    format === 'apng' ||
    format === 'animated-webp' ||
    format === 'mp4' ||
    format === 'webm' ||
    format === 'frames'
  ) {
    const { mediaFile, writeFrames } = await import('../formats/svg-media')
    const size = exportSize(project, { width, height, scale })
    const made = await mediaFile(
      project,
      {
        format: format === 'animated-webp' ? 'webp' : format,
        scale: size.width / project.width,
        fps: fps ?? project.fps,
        background,
      },
      ctx.env,
      () => findBrowser(ctx.env),
    )
    for (const warning of made.warnings) ctx.warn(warning)
    let written = output
    let files: number | undefined
    if (folder) files = await writeFrames(output, made.bytes, force)
    else {
      // a video the browser wrote as WebM is written beside the asked name, an output too;
      // the APNG writer calls its file a png
      if (made.extension !== wanted && format !== 'apng')
        written = resolveOutput(
          `${output.slice(0, -extname(output).length)}.${made.extension}`,
          ctx,
          { force, fresh: true },
        )
      await writeChecked(written, made.bytes)
    }
    return {
      summary: `exported ${basename(path)} as ${format === 'frames' ? `${files ?? 'a ZIP of'} PNG frames` : format === 'apng' ? 'APNG' : format === 'animated-webp' ? 'animated WebP' : made.extension.toUpperCase()} at ${size.width}×${size.height} px to ${basename(written)}${files === undefined ? ` (${made.bytes.length} bytes)` : ''}`,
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
    const [{ optimizedFile }, { svgText }] = await Promise.all([
      import('../formats/svg-export'),
      import('../formats/svg-fonts'),
    ])
    const {
      project: written,
      text,
      missing,
    } = await svgText(project, flagString(args, 'text'), ctx.env)
    if (missing.length)
      ctx.warn({
        code: 'fonts_not_embedded',
        message: `kept as font names, so other devices may show another font: ${missing.join(', ')}`,
      })
    const bytes = await optimizedFile(written, flagString(args, 'svgo'), ctx.cwd, text)
    await write(output, bytes)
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
  const { withEmbeddedFonts } = await import('../formats/svg-fonts')
  const drawn = await withEmbeddedFonts(project, ctx.env)
  const svg = await frameMarkup(drawn.project, time, background, drawn.fontCss)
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
  await write(output, fit.bytes)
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

// ── SVG assets (docs/spec/ai.md, Outside agents, Library SVG assets) ─────

/** The SVG asset library, or the `unavailable` answer. */
function assetLibrary(ctx: CommandContext): SvgAssetFiles {
  const files = svgAssetLibrary(ctx.env)
  if (!files)
    throw unavailable('this installation has no SVG asset library', 'library:svg-assets', {
      suggestion: "draw with `gladoffice svg apply`, or use the user's own SVG files",
      install_hint:
        'set GLADOFFICE_SVG_LIBRARY to a folder with the library (index.json, bundles/, translations/)',
    })
  return files
}

const langOf = (args: ParsedArgs) => flagString(args, 'lang') ?? 'en'

async function assets(query: string, args: ParsedArgs, ctx: CommandContext) {
  const files = assetLibrary(ctx)
  const rawLimit = flagString(args, 'limit')
  const limit = rawLimit === undefined ? 8 : Number(rawLimit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 20)
    throw new CliError(EXIT.usage, '--limit must be a whole number from 1 to 20', undefined, {
      reason: 'invalid_argument',
    })
  // the picker's Style and Category filters
  const filter: { style?: string; category?: string } = {}
  for (const [key, values] of [
    ['style', SVG_ASSET_STYLES],
    ['category', SVG_ASSET_CATEGORIES],
  ] as const) {
    const value = flagString(args, key)
    if (value === undefined) continue
    if (!(values as readonly string[]).includes(value))
      throw new CliError(EXIT.usage, `--${key} must be one of ${values.join(', ')}`, undefined, {
        reason: 'invalid_argument',
      })
    filter[key] = value
  }
  const { searchSvgAssetLibrary } = await import('../formats/svg-assets')
  const hits = await searchSvgAssetLibrary(files, query, limit, langOf(args), filter)
  if (!hits)
    throw new CliError(EXIT.usage, 'give words to search the SVG assets for', undefined, {
      reason: 'missing_argument',
    })
  return {
    summary: hits.length
      ? [
          `${hits.length} SVG asset(s):`,
          ...hits.map(
            (h) =>
              `  ${h.id}  "${h.name}"${h.style ? ` ${h.style}` : ''}${h.animated ? ' animated' : ''} aspect ${h.aspect}${h.motions ? ` motions ${h.motions.join(', ')}` : ''}\n    ${h.path ?? `${h.bundle} (assets["${h.id}"])`}`,
          ),
        ].join('\n')
      : 'no SVG asset matched: try other or fewer words',
    detail: {
      assets: hits,
      hint: 'put one into an .svg or a .glad with `gladoffice svg insert-asset`',
    },
  }
}

async function insertAsset(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const files = assetLibrary(ctx)
  const id = flagString(args, 'asset')
  if (!id)
    throw new CliError(EXIT.usage, 'missing --asset <id>', undefined, {
      reason: 'missing_argument',
      suggestion: 'find one with `gladoffice svg assets <words>`',
    })
  const path = resolveInput(file, ctx)
  const kind = extension(path)
  if (kind !== 'svg' && kind !== 'glad')
    throw new CliError(
      EXIT.usage,
      `${basename(path)}: insert-asset puts an asset into an .svg drawing or a .glad design`,
      undefined,
      { reason: 'invalid_argument' },
    )
  const designOnly = ['id', 'page', 'width', 'x', 'y', 'motion'].find(
    (name) => args.flags[name] !== undefined,
  )
  if (kind === 'svg' && designOnly)
    throw new CliError(EXIT.usage, `--${designOnly} is for a .glad design`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'an asset goes into a drawing centred, at most 80 % of the artboard',
    })
  const { readSvgAssetFile } = await import('../formats/svg-assets')
  const found = await readSvgAssetFile(files, id, langOf(args))
  if ('error' in found)
    throw new CliError(EXIT.usage, found.error, undefined, {
      reason: 'target_not_found',
      suggestion: 'run `gladoffice svg assets <words>` for asset ids',
    })
  const placed =
    kind === 'svg'
      ? await assetIntoDrawing(file, found, ctx)
      : await assetIntoDesign(path, found, args, ctx)
  const detail = { asset: found.asset.id, id: placed.id, travel: placed.travel }
  if (flagBool(args, 'dry-run'))
    return { summary: `dry run: "${found.asset.name}" fits, nothing written`, detail }
  const output = inPlaceOutput(args, ctx, path)
  placed.check(output)
  await placed.save(output)
  return {
    summary: `inserted "${found.asset.name}" into ${basename(output)} as ${placed.id}`,
    outputPath: output,
    detail: { ...detail, hint: placed.hint },
  }
}

interface AssetFile {
  asset: { id: string; name: string; width: number; height: number }
  name: string
  bytes: Uint8Array
}

/** what an insert made: the new element's id, the output check and the write */
interface Placed {
  id: string
  /** the px/s of a motion that walks in place */
  travel?: number
  check: (output: string) => void
  save: (output: string) => Promise<void>
  hint: string
}

/** an `.svg`: one group of editable shapes, as the SVG editor's Assets button inserts it */
async function assetIntoDrawing(
  file: string | undefined,
  found: AssetFile,
  ctx: CommandContext,
): Promise<Placed> {
  const { path, drawing } = await load(file, ctx)
  const { withAsset } = await import('@gladoffice/svg/insert-asset')
  let placed: ReturnType<typeof withAsset>
  try {
    placed = withAsset(drawing.project, found)
  } catch (err) {
    throw new CliError(
      EXIT.file,
      `${found.asset.id}: the asset could not be read (${err instanceof Error ? err.message : String(err)})`,
      undefined,
      { reason: 'invalid_file' },
    )
  }
  return {
    id: placed.id,
    check: (output) => {
      svgPath(output, 'a drawing is saved as .svg')
      assertNotOverNewerDrawing(drawing, path, output)
    },
    save: async (output) => writeChecked(output, await drawingFile(placed.project)),
    hint: 'run `gladoffice svg read` for its layers, then `gladoffice svg apply` to move or style it',
  }
}

/** a `.glad`: an SVG picture or moving parts, as the design agent's svg_asset_insert puts it */
async function assetIntoDesign(
  path: string,
  found: AssetFile,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<Placed> {
  const design = await import('../formats/design')
  const { imageTarget } = await import('@gladoffice/artboard/agent/op-common')
  const { fillWithSvgPicture, svgAssetMaker } =
    await import('@gladoffice/artboard/agent/svg-asset-tools')
  const notes = design.newNotes()
  const doc = structuredClone(await design.readDesignFile(path, path, notes))
  for (const warning of design.readNoteWarnings(path, notes)) ctx.warn(warning)
  const { width, height } = found.asset
  const picture = {
    src: `data:image/svg+xml;base64,${Buffer.from(found.bytes).toString('base64')}`,
    aspect: width / height || 1,
  }
  const frame = flagString(args, 'id')
  const motion = flagString(args, 'motion')
  let id: string
  let travel: number | undefined
  if (frame !== undefined) {
    if (motion !== undefined)
      throw new CliError(EXIT.usage, '--motion makes a new group: leave --id out', undefined, {
        reason: 'invalid_argument',
      })
    const target = imageTarget(doc, frame)
    if (typeof target === 'string')
      throw new CliError(EXIT.usage, target, undefined, {
        reason: 'target_not_found',
        suggestion: 'run `gladoffice design read` for the image element ids',
      })
    fillWithSvgPicture(target.el, picture)
    id = frame
  } else {
    const page = numberFlag(args, 'page', 0) ?? 0
    if (!Number.isInteger(page) || page >= doc.pages.length)
      throw new CliError(
        EXIT.usage,
        `--page out of range (0-${doc.pages.length - 1})`,
        { valid_range: [0, doc.pages.length - 1] },
        { reason: 'out_of_range' },
      )
    const made = (await svgAssetMaker(motion))(doc, doc.pages[page]!, picture, found.asset.name, {
      width: numberFlag(args, 'width', 1),
      x: numberFlag(args, 'x', -Infinity),
      y: numberFlag(args, 'y', -Infinity),
    })
    if ('error' in made)
      throw new CliError(EXIT.usage, made.error, undefined, { reason: 'target_not_found' })
    doc.pages[page]!.elements.push(made.element)
    id = made.element.id
    travel = made.travel
  }
  return {
    id,
    travel,
    check: (output) => design.assertNotOverNewer(notes, path, output),
    save: (output) =>
      design.saveDesign(output, doc, design.writesFolder(output, isGladFolder(path))),
    hint: 'run `gladoffice design read` to confirm; `gladoffice design apply` moves or resizes it',
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const SVG_WARNING_CODES = ['lottie_export', 'svg_import'] as const
