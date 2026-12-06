// SPDX-License-Identifier: Apache-2.0
/**
 * The design area's headless exports (exports/types.ts; docs/spec/conversions.md, Headless
 * exports): a .glad design or a .pptx deck through the Export dialog's own exports (PDF,
 * page pictures, PowerPoint, HTML) run on the CLI's design page in a local browser by the
 * shared headless export (formats/headless-export.ts, src/design-page-files.ts), the
 * HyperFrames video composition, and a deck as Slides' Project file (in Node). Loaded on
 * first use.
 */
import { basename } from 'node:path'
import { unzipSync } from 'fflate'
import { exportsToSlides } from '@gladoffice/artboard/export/formats'
import { writeGlad } from '@gladoffice/artboard/export/glad-package'
import { resolveKind } from '@gladoffice/artboard/export/html/kind'
import { flagBool, flagString } from '../args'
import { resolveOutput } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'
import { missingFontWarning, type FontReport } from '../formats/design-fonts'
import { designToHyperFrames, openDesign, openPresentation } from '../formats/design-render'
import { headlessExport } from '../formats/headless-export'
import type { ExportCall, Produced } from './types'
import { PICTURE_ONLY_SLIDES } from './design-routes'
import { jpegQuality, scale, writePagePictures } from './page-pictures'

/** which of this area's options each target reads */
const OPTIONS: Record<string, readonly string[]> = {
  scale: ['pdf', 'png', 'jpg'],
  quality: ['jpg'],
  'html-format': ['html'],
  exact: ['html'],
}

export async function produce(call: ExportCall): Promise<Produced> {
  const { to, args, ctx } = call
  for (const [option, targets] of Object.entries(OPTIONS))
    if (args.flags[option] !== undefined && !targets.includes(to))
      ctx.warn({
        code: 'option_ignored',
        message: `--${option} applies to ${targets.join(', ')}, not to ${to}: it was ignored`,
      })
  if (to === 'pdf') return pdf(call)
  if (to === 'png' || to === 'jpg') return pictures(call)
  if (to === 'pptx') return pptx(call)
  if (to === 'html') return html(call)
  if (to === 'hyperframes' || to === 'zip') return hyperframes(call)
  if (to === 'glad') return projectFile(call)
  throw new CliError(EXIT.usage, `cannot export .${call.from} to .${to}`, undefined, {
    reason: 'unsupported',
  })
}

/** the dialog's PDF */
async function pdf({ input, from, args, ctx }: ExportCall): Promise<Produced> {
  const { bytes, made, fonts } = await headlessExport<{
    bytes: number
    pages: number
    missingFonts: string[]
    textLayer: boolean
  }>(
    input,
    ctx,
    'gladofficeExportPdf',
    { scale: scale(args) },
    { onProgress: (done, total) => ctx.log(`page ${done}/${total}`) },
  )
  warnFonts(ctx, fonts)
  if (made.missingFonts.length)
    ctx.warn({
      code: 'fonts_in_picture',
      message: `text in ${made.missingFonts.join(', ')} is part of the page picture, not selectable text: the PDF has no file of that font to embed`,
      suggestion: 'use a GladOffice font (guide design) for text that must be selectable',
    })
  return {
    bytes,
    detail: {
      format: 'pdf',
      pages: made.pages,
      fonts,
      text_in_picture: made.missingFonts,
      ...(from === 'pptx'
        ? {
            text_layer: made.textLayer,
            ...(!made.textLayer ? { note: PICTURE_ONLY_SLIDES } : {}),
          }
        : {}),
    },
  }
}

/** every page as a picture: the output file for one page, `<stem>-NN.<ext>` for several */
async function pictures({ input, to, output, args, ctx }: ExportCall): Promise<Produced> {
  const jpeg = to === 'jpg'
  const quality = jpeg ? jpegQuality(args) : undefined
  const { bytes, made, fonts } = await headlessExport<{ bytes: number; pages: number }>(
    input,
    ctx,
    'gladofficeExportPictures',
    { format: jpeg ? 'jpeg' : 'png', scale: scale(args), quality: quality ?? 100 },
    { onProgress: (done, total) => ctx.log(`page ${done}/${total}`) },
  )
  warnFonts(ctx, fonts)
  const zip = unzipSync(bytes)
  const files = Object.keys(zip)
    .sort()
    .map((name) => zip[name]!)
  const written = await writePagePictures(input, output, to, files, args, ctx)
  return {
    output: written.output,
    detail: {
      format: to,
      pages: made.pages,
      files: written.files,
      scale: scale(args),
      ...(quality !== undefined ? { quality } : {}),
      fonts,
    },
  }
}

/** the dialog's PowerPoint: decks and designs only, as in the app */
async function pptx({ input, ctx }: ExportCall): Promise<Produced> {
  const kind = resolveKind(await openDesign(input))
  if (!exportsToSlides(kind))
    throw new CliError(
      EXIT.usage,
      `a ${kind} cannot be exported to PowerPoint: the app exports only decks and designs to .pptx`,
      undefined,
      {
        reason: 'unsupported',
        suggestion: `export it with --to ${kind === 'video' ? 'mp4' : 'html'}, or its pages with --to pdf or --to png`,
      },
    )
  const { bytes, made, fonts } = await headlessExport<{
    bytes: number
    slides: number
    skipped: number
    flyThroughLosses?: string[]
  }>(input, ctx, 'gladofficeExportPptx', {})
  warnFonts(ctx, fonts)
  if (made.skipped)
    ctx.warn({
      code: 'elements_skipped',
      message: `${made.skipped} element(s) could not be exported to PowerPoint and were left out`,
      suggestion: 'export the pages as pictures (--to png) or as a PDF to keep them',
    })
  // the fly-through's moves PowerPoint does not play (docs/spec/fly-through.md, 5)
  if (made.flyThroughLosses?.length)
    ctx.warn({
      code: 'fly_through_not_in_pptx',
      message: `PowerPoint leaves out: ${made.flyThroughLosses.join(', ')}`,
      suggestion: 'export to HTML (--to html) or a video (--to mp4) to keep the fly-through moving',
    })
  return { bytes, detail: { format: 'pptx', slides: made.slides, skipped: made.skipped, fonts } }
}

/** the dialog's HTML: a website or app as its folder in a zip, the rest as one file */
async function html({ input, output, args, ctx }: ExportCall): Promise<Produced> {
  const raw = flagString(args, 'html-format')
  if (raw !== undefined && raw !== 'folder' && raw !== 'single')
    throw new CliError(EXIT.usage, `--html-format ${raw} is not folder or single`, undefined, {
      reason: 'invalid_argument',
      suggestion:
        'pass --html-format folder (the website folder as a zip) or --html-format single (one file)',
    })
  const kind = resolveKind(await openDesign(input))
  const format = raw ?? (kind === 'site' || kind === 'app' ? 'folder' : 'single')
  const { bytes, made, fonts } = await headlessExport<{ bytes: number; missingFonts: string[] }>(
    input,
    ctx,
    'gladofficeExportHtml',
    { format, exact: flagBool(args, 'exact') },
  )
  warnFonts(ctx, fonts)
  if (made.missingFonts.length)
    ctx.warn({
      code: 'fonts_not_embedded',
      message: `not embedded, so other devices may show another font: ${made.missingFonts.join(', ')}`,
    })
  let written = output
  if (format === 'folder' && /\.html?$/i.test(output)) {
    written = output.replace(/\.html?$/i, '-html.zip')
    if (/\.html?$/i.test(flagString(args, 'out') ?? ''))
      ctx.warn({
        code: 'html_folder',
        message: `a ${kind} exports as a website folder: written as the zip ${basename(written)}`,
        suggestion: 'pass --html-format single for one HTML file',
      })
    resolveOutput(written, ctx, { force: flagBool(args, 'force'), fresh: true })
  }
  const pages =
    format === 'folder'
      ? Object.keys(unzipSync(bytes, { filter: (f) => f.name.endsWith('.html') })).sort()
      : undefined
  return {
    bytes,
    ...(written !== output ? { output: written } : {}),
    detail: { format: format === 'folder' ? 'website folder (zip)' : 'html', kind, pages, fonts },
  }
}

/** the import report's pictures the app turns into PNGs in the browser (pptx-artboard RASTERIZE) */
const NOT_RASTERIZED = new Set(['picture.metafile', 'fill.picture'])

/**
 * A deck as Slides' Project file (`exportAs('glad')` of a deck opened from PowerPoint): the
 * Slides import, the decorations the editor infers on opening (artboard island `fromPptx`),
 * the app's .glad writer. No browser: WMF, EMF and TIFF pictures stay empty and warn.
 */
async function projectFile({ input, ctx }: ExportCall): Promise<Produced> {
  const { doc, report } = await openPresentation(input)
  const { fillDeco } = await import('@gladoffice/artboard/utils/deco')
  fillDeco(doc)
  const empty = report.items
    .filter((item) => item.severity === 'lost' && NOT_RASTERIZED.has(item.code))
    .reduce((n, item) => n + item.count, 0)
  if (empty)
    ctx.warn({
      code: 'pictures_not_converted',
      message: `${empty} WMF, EMF or TIFF picture(s) stay empty: the app turns them into PNGs in the browser`,
      suggestion: 'open the deck in the GladOffice app and save it as a project file there',
    })
  return {
    bytes: await writeGlad(doc),
    detail: { format: 'glad', kind: doc.kind, pages: doc.pages.length },
  }
}

/** the HyperFrames video composition (docs/spec/video.md, 5 and 6) */
async function hyperframes({ input, to, output, args, ctx }: ExportCall): Promise<Produced> {
  let written = output
  if (to === 'hyperframes' && output.endsWith('.hyperframes')) {
    written = output.replace(/\.hyperframes$/, '-hyperframes.zip')
    resolveOutput(written, ctx, { force: flagBool(args, 'force'), fresh: true })
  }
  const made = await designToHyperFrames(input, ctx)
  return {
    bytes: made.bytes,
    ...(written !== output ? { output: written } : {}),
    detail: {
      format:
        'HyperFrames video composition (index.html and media/ in a zip; not a website: --to html)',
      fonts: made.fonts,
      ...(made.lossy.length ? { lossy: made.lossy } : {}),
    },
  }
}

function warnFonts(ctx: CommandContext, fonts: FontReport): void {
  const warning = missingFontWarning(fonts)
  if (warning) ctx.warn(warning)
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const DESIGN_EXPORTS_WARNING_CODES = [
  'elements_skipped',
  'fonts_in_picture',
  'fonts_not_embedded',
  'html_folder',
  'option_ignored',
  'pictures_not_converted',
  'fly_through_not_in_pptx',
] as const
