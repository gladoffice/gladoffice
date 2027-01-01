// SPDX-License-Identifier: Apache-2.0
/**
 * The design area's headless exports (exports/types.ts; docs/spec/conversions.md, Headless
 * exports): a .glad design or a .pptx deck through the Export dialog's own exports (PDF,
 * page pictures, PowerPoint, HTML, SVG, Word, video and animated pictures) run on the CLI's
 * design page in a local browser by the shared headless export (formats/headless-export.ts,
 * src/design-page-files.ts, src/design-page-video.ts), the HyperFrames video composition,
 * the Remotion project of a video or a deck, and a deck as Slides' Project file (in Node).
 * Loaded on first use.
 */
import { basename } from 'node:path'
import { unzipSync } from 'fflate'
import { PNG } from 'pngjs'
import { metricCompatible } from '@gladoffice/fonts/metric-compatible'
import { exportsToRemotion, exportsToSlides } from '@gladoffice/artboard/export/formats'
import { shownPages } from '@gladoffice/artboard/export/print'
import { resolveKind } from '@gladoffice/artboard/export/html/kind'
import type { Framework } from '@gladoffice/artboard/export/dialog-exports'
import { missingAlt, missingAltList } from '@gladoffice/artboard/export/html/missing-alt'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { pageDeadEnds } from '@gladoffice/artboard/agent/site-dead-ends'
import { captionsFile } from '@gladoffice/artboard/video/subtitles'
import { flagBool, flagString } from '../args'
import { resolveOutput } from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'
import { serializeDesign } from '../formats/design'
import { missingFontWarning, type FontReport } from '../formats/design-fonts'
import { designToHyperFrames, openDesign, openPresentation } from '../formats/design-render'
import { headlessExport } from '../formats/headless-export'
import {
  convertMotion,
  designMoves,
  MOTION_FORMATS,
  type MotionFormat,
} from '../formats/design-export'
import { pictureBrowser } from '../formats/image-browser'
import { qualityStart, savedAs, saveFlags } from '../formats/image-file'
import { pictureTextNote } from '../text-in-picture'
import type { DeckTurn } from '@gladoffice/artboard/agent/deck-turn'
import { dialogName } from './dialog-name'
import type { ExportCall, Produced } from './types'
import { PICTURE_ONLY_SLIDES } from './design-routes'
import { jpegQuality, scale, writePagePictures } from './page-pictures'

/** which of this area's options each target reads */
const OPTIONS: Record<string, readonly string[]> = {
  // webp: a still design's (stillWebp)
  scale: ['pdf', 'png', 'jpg', 'zip', 'webp'],
  quality: ['jpg', 'mp4', 'webm', 'webp'],
  'html-format': ['html'],
  notes: ['site', 'video'],
  exact: ['html', 'pptx'],
  fps: MOTION_FORMATS,
  resolution: MOTION_FORMATS,
  'seconds-per-page': MOTION_FORMATS,
  transparent: ['png', 'webp'],
  marks: ['pdf'],
  // the formats whose dialog offers Current page or All pages
  pages: ['pdf', 'png', 'jpg', 'svg', 'docx', ...MOTION_FORMATS],
}

/** the numbers of the hidden slides an export of the whole deck leaves out (design-slides-more.md) */
async function hiddenLeftOut({ input, from, to, args }: ExportCall) {
  const paged = ['pdf', 'png', 'jpg', 'svg', 'docx', 'handouts'].includes(to)
  if (args.flags.pages !== undefined || !(paged || (to === 'zip' && from !== 'glad'))) return {}
  const doc = await openDesign(input)
  const shown = new Set(shownPages(doc))
  const hidden = doc.pages.flatMap((_, i) => (shown.has(i) ? [] : [i + 1]))
  return hidden.length ? { hidden_left_out: hidden } : {}
}

export async function produce(call: ExportCall): Promise<Produced> {
  const made = await produceFile(call)
  return { ...made, detail: { ...made.detail, ...(await hiddenLeftOut(call)) } }
}

/** `--pages`: the pages an export takes (headless-export.ts) */
const pages = (args: ExportCall['args']) => ({ pages: flagString(args, 'pages') })

async function produceFile(call: ExportCall): Promise<Produced> {
  const { input, from, to, output, args, ctx } = call
  // only some pages written as the whole document would be a wrong file, not a lost choice
  if (args.flags.pages !== undefined && !OPTIONS.pages!.includes(to))
    throw new CliError(EXIT.usage, `--pages: ${to} is always the whole document`, undefined, {
      reason: 'invalid_argument',
      suggestion: `--pages applies to ${OPTIONS.pages!.join(', ')}`,
    })
  for (const [option, targets] of Object.entries(OPTIONS))
    if (args.flags[option] !== undefined && !targets.includes(to))
      ctx.warn({
        code: 'option_ignored',
        message: `--${option} applies to ${targets.join(', ')}, not to ${to}: it was ignored`,
      })
  if (to === 'pdf') return pdf(call)
  if (to === 'png' || to === 'jpg') return pictures(call)
  if (to === 'webp' && !designMoves(await openDesign(input))) return stillWebp(call)
  if (to === 'pptx') return pptx(call)
  if (to === 'html') return html(call)
  if (to === 'svg') return svg(call)
  if (to === 'docx') return docx(call)
  if ((MOTION_FORMATS as readonly string[]).includes(to))
    return convertMotion(input, output, to as MotionFormat, args, ctx)
  // a deck's zip is the slide pictures, as Slides exports it; a design's the composition
  if (to === 'zip' && from !== 'glad') return picturesZip(call)
  if (to === 'hyperframes' || to === 'zip') return hyperframes(call)
  if (to === 'glad') return projectFile(call)
  if (to === 'site' || to === 'video') return turned(call, to)
  if (to === 'deck') return deckOfVideo(call)
  if (to === 'handouts') return handouts(call)
  if (to === 'astro' || to === 'hugo') return project(call, to)
  if (to === 'remotion') return remotion(call)
  if (to === 'srt' || to === 'vtt') return subtitles(call, to)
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
    pictureTexts: string[]
  }>(
    input,
    ctx,
    'gladofficeExportPdf',
    { scale: scale(args), marks: flagBool(args, 'marks') },
    { onProgress: (done, total) => ctx.log(`page ${done}/${total}`), ...pages(args) },
  )
  for (const font of fonts.missing) font.fallback = metricCompatible(font.family) ?? font.fallback
  warnFonts(ctx, fonts)
  if (made.missingFonts.length)
    ctx.warn({
      code: 'fonts_in_picture',
      message: `text in ${made.missingFonts.join(', ')} is part of the page picture, not selectable text: the PDF has no file of that font to embed`,
      suggestion: 'use a GladOffice font (guide design) for text that must be selectable',
    })
  const inPicture = pictureTextNote(made.pictureTexts)
  if (inPicture) ctx.warn({ code: 'text_in_picture', message: inPicture })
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
    {
      format: jpeg ? 'jpeg' : 'png',
      scale: scale(args),
      quality: quality ?? 100,
      clear: !jpeg && flagBool(args, 'transparent'),
    },
    { onProgress: (done, total) => ctx.log(`page ${done}/${total}`), ...pages(args) },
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

/**
 * a design that does not move as a still WebP: the page's PNG as `--to png` draws it, written
 * as WebP by the image editor's encoders (lossy in the local browser, `--lossless` ours)
 */
async function stillWebp(call: ExportCall): Promise<Produced> {
  const { input, output, args, ctx } = call
  const flags = saveFlags(args, 'webp')
  const { bytes, made, fonts } = await headlessExport<{ bytes: number; pages: number }>(
    input,
    ctx,
    'gladofficeExportPictures',
    { format: 'png', scale: scale(args), quality: 100, clear: flagBool(args, 'transparent') },
    pages(args),
  )
  warnFonts(ctx, fonts)
  const [png] = Object.values(unzipSync(bytes))
  const read = PNG.sync.read(Buffer.from(png!))
  const p = { width: read.width, height: read.height, data: new Uint8ClampedArray(read.data) }
  const browser = pictureBrowser(ctx.env)
  try {
    const webp = flags.lossless
      ? (await import('@gladoffice/image-editor/formats/webp-lossless')).webpLossless(p)
      : await browser.encode(p, 'image/webp', flags.quality ?? (await qualityStart()))
    const written = await writePagePictures(input, output, 'webp', [webp], args, ctx)
    return {
      output: written.output,
      detail: {
        ...savedAs('webp', flags, await qualityStart()),
        animated: false,
        pages: made.pages,
        width: p.width,
        height: p.height,
        scale: scale(args),
        fonts,
      },
    }
  } finally {
    await browser.close()
  }
}

/** the dialog's PowerPoint: decks and designs only, as in the app */
async function pptx({ input, args, ctx }: ExportCall): Promise<Produced> {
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
  const { bytes, made, fonts } = await headlessExport<
    PptxLosses & {
      bytes: number
      slides: number
      skipped: number
      clips: number[]
      beyondClicks: number[]
      flyThroughLosses?: string[]
      recordingLosses?: string[]
    }
  >(input, ctx, 'gladofficeExportPptx', { exact: flagBool(args, 'exact') })
  warnFonts(ctx, fonts)
  for (const warning of pptxLossWarnings(made)) ctx.warn(warning)
  if (made.beyondClicks.length)
    ctx.warn({
      code: 'slides_beyond_clicks',
      message: `clicks cannot show all of the animation of slide ${made.beyondClicks.join(', ')}`,
      suggestion:
        '--exact writes these slides as video clips, one for each click: they play as they are, but nothing on them can be edited, their links and click triggers stop working, and the file grows by about 1 MB for every ten seconds',
    })
  // the fly-through's moves PowerPoint does not play (docs/spec/fly-through.md, 5)
  if (made.flyThroughLosses?.length)
    ctx.warn({
      code: 'fly_through_not_in_pptx',
      message: `PowerPoint leaves out: ${made.flyThroughLosses.join(', ')}`,
      suggestion: 'export to HTML (--to html) or a video (--to mp4) to keep the fly-through moving',
    })
  if (made.recordingLosses?.length)
    ctx.warn({
      code: 'recording_not_in_pptx',
      message: `PowerPoint leaves out of the recorded talk: ${made.recordingLosses.join(', ')}`,
      suggestion: 'export the talk as a video (--to mp4 --recording) to keep it whole',
    })
  return {
    bytes,
    detail: {
      format: 'pptx',
      slides: made.slides,
      skipped: made.lost.length,
      lost: made.lost,
      ...(made.clips.length ? { clips: made.clips } : {}),
      fonts,
    },
  }
}

interface PptxLosses {
  lost: { slide: number; kind: string }[]
  effects: string[]
  smartArtAsShapes: number[]
  workbooks: number
  scaled?: boolean
  leftOut?: string[]
  settings?: string[]
}

/** The PowerPoint export's notice as warnings, each loss named (pptx-mapping.md, Lossy on export). */
export function pptxLossWarnings(losses: PptxLosses) {
  const { lost, effects, smartArtAsShapes, workbooks, scaled, leftOut, settings } = losses
  const warnings = []
  if (settings?.includes('Timeline'))
    warnings.push({
      code: 'slide_timeline_as_clicks',
      message:
        "PowerPoint has no slide timeline: each pause point is a click, and the notes of the segments joined their slide's notes",
      suggestion: 'export to HTML (--to html) or a video (--to mp4)',
    })
  if (scaled)
    warnings.push({
      code: 'pages_scaled',
      message: 'Pages scaled to fit slides of 1 to 56 inches',
      suggestion: 'set a page size between 1 and 56 inches to keep the measurements',
    })
  if (lost.length)
    warnings.push({
      code: 'elements_skipped',
      message: `${lost.length} element(s) could not be exported to PowerPoint and were left out: ${lost
        .map((l) => `slide ${l.slide} ${l.kind}`)
        .join(', ')}`,
      suggestion: 'export the pages as pictures (--to png) or as a PDF to keep them',
    })
  if (effects.length)
    warnings.push({
      code: 'animations_changed',
      message: `PowerPoint plays these animation effects as others or leaves them out: ${effects.join(', ')}`,
      suggestion: 'export to HTML (--to html) or a video (--to mp4) to keep them as they are',
    })
  if (workbooks)
    warnings.push({
      code: 'chart_workbooks_replaced',
      message: `${workbooks} chart(s) that came from a PowerPoint file have a new Excel workbook with only their values, without the formulas and other sheets of the old one`,
      suggestion: 'to keep the workbooks, edit the PowerPoint file itself with slides apply',
    })
  if (leftOut?.length)
    warnings.push({
      code: 'settings_left_out',
      message: `PowerPoint leaves out: ${leftOut.join(', ')} (it has no such lock, only regular and bold, no font width or other axes, and shows an embed as a linked box)`,
      suggestion: 'keep the .glad file to go on editing with them',
    })
  if (smartArtAsShapes.length)
    warnings.push({
      code: 'smartart_as_shapes',
      message: `SmartArt that is turned, in another group, or whose shapes have links or animations of their own, and a mind map or a flowchart that is half clear, has links or animations, or has hand-drawn shapes, is saved as plain shapes: slide ${smartArtAsShapes.join(', ')}`,
    })
  return warnings
}

/** The export dialog's missing-alt notice as a warning (website-app.md, Semantic HTML export). */
export function missingAltWarning(doc: ArtboardDocument) {
  const found = missingAlt(doc)
  if (!found.length) return null
  return {
    code: 'missing_alt',
    message: `pictures without alt text: ${missingAltList(found, 'Picture', (count) => `${count} more`)}`,
    suggestion:
      'give each picture its alt text (design apply), or an empty alt for a decorative one',
  }
}

/** the design at `input` as the Export dialog's HTML, with what the dialog and the check warn of */
export async function designHtml(
  input: string,
  doc: ArtboardDocument,
  args: { format: 'folder' | 'single'; exact: boolean },
  ctx: CommandContext,
) {
  // what design check names as dead ends, said where the site is made (website-app.md, Dead ends)
  doc.pages.forEach((page, i) => {
    for (const d of pageDeadEnds(doc, page))
      ctx.warn({ code: d.code, message: `page ${i}: ${d.message}`, suggestion: d.fix })
  })
  const noAlt = missingAltWarning(doc)
  if (noAlt) ctx.warn(noAlt)
  const { bytes, made, fonts } = await headlessExport<{ bytes: number; missingFonts: string[] }>(
    input,
    ctx,
    'gladofficeExportHtml',
    args,
  )
  warnFonts(ctx, fonts)
  warnNotEmbedded(ctx, made.missingFonts)
  return { bytes, fonts }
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
  const doc = await openDesign(input)
  const kind = resolveKind(doc)
  const format = raw ?? (kind === 'site' || kind === 'app' ? 'folder' : 'single')
  const { bytes, fonts } = await designHtml(
    input,
    doc,
    { format, exact: flagBool(args, 'exact') },
    ctx,
  )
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

/** the dialog's SVG: one page as the file, several as `<stem>-svg.zip` with a file per page */
async function svg({ input, output, args, ctx }: ExportCall): Promise<Produced> {
  const { bytes, made, fonts } = await headlessExport<{
    bytes: number
    pages: number
    missingFonts: string[]
  }>(input, ctx, 'gladofficeExportSvg', {}, pages(args))
  warnFonts(ctx, fonts)
  warnNotEmbedded(ctx, made.missingFonts)
  let written = output
  if (made.pages > 1 && /\.svg$/i.test(output)) {
    written = output.replace(/\.svg$/i, '-svg.zip')
    if (/\.svg$/i.test(flagString(args, 'out') ?? ''))
      ctx.warn({
        code: 'svg_pages_zip',
        message: `${made.pages} pages export as one SVG each: written as the zip ${basename(written)}`,
      })
    resolveOutput(written, ctx, { force: flagBool(args, 'force'), fresh: true })
  }
  return {
    bytes,
    ...(written !== output ? { output: written } : {}),
    detail: { format: made.pages > 1 ? 'svg pages (zip)' : 'svg', pages: made.pages, fonts },
  }
}

/** the dialog's Word export (docs/spec/design-docx-export.md): designs and decks */
async function docx({ input, args, ctx }: ExportCall): Promise<Produced> {
  const kind = resolveKind(await openDesign(input))
  if (kind !== 'design' && kind !== 'deck')
    throw new CliError(
      EXIT.usage,
      `a ${kind} cannot be exported to Word: designs and decks can`,
      undefined,
      { reason: 'unsupported', suggestion: 'export its pages with --to pdf' },
    )
  const { bytes, made, fonts } = await headlessExport<{
    bytes: number
    pages: number
    warnings: string[]
  }>(
    input,
    ctx,
    'gladofficeExportDocx',
    {},
    { onProgress: (done, total) => ctx.log(`page ${done}/${total}`), ...pages(args) },
  )
  warnFonts(ctx, fonts)
  return {
    bytes,
    detail: {
      format: 'docx',
      pages: made.pages,
      fonts,
      ...(made.warnings.length ? { notes: made.warnings } : {}),
    },
  }
}

/** a deck's slides as PNG pictures in one zip (`pagesZip`), as Slides' Export › ZIP */
async function picturesZip({ input, args, ctx }: ExportCall): Promise<Produced> {
  const { bytes, made, fonts } = await headlessExport<{ bytes: number; pages: number }>(
    input,
    ctx,
    'gladofficeExportPictures',
    { format: 'png', scale: scale(args), quality: 100 },
    { onProgress: (done, total) => ctx.log(`page ${done}/${total}`) },
  )
  warnFonts(ctx, fonts)
  return {
    bytes,
    detail: { format: 'zip (a PNG per slide)', pages: made.pages, scale: scale(args), fonts },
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
  const doc = await powerPointDeck(input, ctx)
  return {
    bytes: await serializeDesign(doc),
    detail: { format: 'glad', kind: doc.kind, pages: doc.pages.length },
  }
}

async function powerPointDeck(input: string, ctx: CommandContext): Promise<ArtboardDocument> {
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
  return doc
}

/** a deck as a website or a video, a .glad (docs/spec/conversions.md, 14; no browser) */
async function turned(call: ExportCall, to: DeckTurn): Promise<Produced> {
  const { input, from, args, ctx } = call
  const deck = from === 'glad' ? await openDesign(input) : await powerPointDeck(input, ctx)
  const kind = resolveKind(deck)
  if (kind !== 'deck')
    throw new CliError(EXIT.usage, `a ${kind} does not become a ${to}: a deck does`, undefined, {
      reason: 'unsupported',
    })
  const { deckTurn } = await import('@gladoffice/artboard/agent/deck-turn')
  const doc = deckTurn(deck, to, flagBool(args, 'notes'))
  return {
    bytes: await serializeDesign(doc),
    output: dialogName(call, 'glad'),
    detail: { format: 'glad', kind: to, slides: deck.pages.length, pages: doc.pages.length },
  }
}

/** a video as a deck, a .glad (docs/spec/video.md, Videos as presentations; no browser) */
async function deckOfVideo(call: ExportCall): Promise<Produced> {
  const video = await openDesign(call.input)
  const kind = resolveKind(video)
  if (kind !== 'video')
    throw new CliError(EXIT.usage, `a ${kind} does not become a deck: a video does`, undefined, {
      reason: 'unsupported',
    })
  const { videoDeck } = await import('@gladoffice/artboard/video/video-deck')
  const { deck, left } = videoDeck(video)
  if (left.length)
    call.ctx.warn({
      code: 'video_parts_dropped',
      message: `a presentation has no place for these parts of the video: ${left.join(', ')}`,
    })
  return {
    bytes: await serializeDesign(deck),
    output: dialogName(call, 'glad'),
    detail: { format: 'glad', kind: 'deck', slides: deck.pages.length },
  }
}

/** Slides' handouts (docs/spec/conversions.md, Handouts): a deck's slides and notes in Word */
async function handouts(call: ExportCall): Promise<Produced> {
  const { input, from, ctx } = call
  const kind = from === 'glad' ? resolveKind(await openDesign(input)) : 'deck'
  if (kind !== 'deck')
    throw new CliError(EXIT.usage, `a ${kind} has no handouts: decks do`, undefined, {
      reason: 'unsupported',
      suggestion: 'export it to Word with --to docx',
    })
  const written = dialogName(call, 'docx')
  const { bytes, made, fonts } = await headlessExport<{ bytes: number; pages: number }>(
    input,
    ctx,
    'gladofficeExportHandouts',
    {},
    { onProgress: (done, total) => ctx.log(`slide ${done}/${total}`) },
  )
  warnFonts(ctx, fonts)
  return {
    bytes,
    ...(written !== call.output ? { output: written } : {}),
    detail: { format: 'handouts (docx)', slides: made.pages, fonts },
  }
}

/** a video's captions as Captions › Export subtitles writes them (docs/spec/video.md, 10) */
async function subtitles({ input }: ExportCall, to: 'srt' | 'vtt'): Promise<Produced> {
  const doc = await openDesign(input)
  const cues = (doc.captions?.cues ?? []).filter((cue) => cue.text.trim()).length
  if (!cues)
    throw new CliError(EXIT.usage, `${basename(input)} has no captions`, undefined, {
      reason: 'target_not_found',
      suggestion: 'add captions with design apply setCaptions first',
    })
  return { bytes: new TextEncoder().encode(captionsFile(doc, to)), detail: { format: to, cues } }
}

/** the Astro or Hugo project of a website or app, a zip */
export async function designProject(input: string, framework: Framework, ctx: ExportCall['ctx']) {
  const { bytes, made, fonts } = await headlessExport<{ bytes: number; missingFonts: string[] }>(
    input,
    ctx,
    'gladofficeExportProject',
    { framework, name: basename(input).replace(/\.[^.]+$/, '') },
  )
  warnFonts(ctx, fonts)
  warnNotEmbedded(ctx, made.missingFonts)
  return { bytes, fonts }
}

const FRAMEWORKS: Record<Framework, string> = { astro: 'an Astro', hugo: 'a Hugo' }

/** a website or app as an Astro or Hugo project (docs/spec/editors/website-app.md, Export) */
async function project(call: ExportCall, framework: Framework): Promise<Produced> {
  const { input, ctx } = call
  const doc = await openDesign(input)
  const kind = resolveKind(doc)
  const noAlt = missingAltWarning(doc)
  if (noAlt) ctx.warn(noAlt)
  if (kind !== 'site' && kind !== 'app')
    throw new CliError(
      EXIT.usage,
      `a ${kind} cannot be exported as ${FRAMEWORKS[framework]} project: websites and apps can`,
      undefined,
      { reason: 'unsupported', suggestion: 'export it with --to html' },
    )
  const written = dialogName(call, 'zip')
  const { bytes, fonts } = await designProject(input, framework, ctx)
  return {
    bytes,
    ...(written !== call.output ? { output: written } : {}),
    detail: { format: `${FRAMEWORKS[framework].split(' ')[1]} project (zip)`, kind, fonts },
  }
}

/** a video or a deck as a Remotion project (docs/spec/video.md, 13) */
async function remotion(call: ExportCall): Promise<Produced> {
  const { input, from, ctx } = call
  const kind = from === 'glad' ? resolveKind(await openDesign(input)) : 'deck'
  if (!exportsToRemotion(kind))
    throw new CliError(
      EXIT.usage,
      `a ${kind} cannot be exported as a Remotion project: videos and decks can`,
      undefined,
      { reason: 'unsupported', suggestion: 'export it with --to hyperframes or --to mp4' },
    )
  const written = dialogName(call, 'zip')
  const { bytes, made, fonts } = await headlessExport<{
    bytes: number
    leftOut: { name: string; what: string }[]
    missingFonts: string[]
  }>(input, ctx, 'gladofficeExportRemotion', {})
  warnFonts(ctx, fonts)
  warnNotEmbedded(ctx, made.missingFonts)
  return {
    bytes,
    ...(written !== call.output ? { output: written } : {}),
    detail: {
      format: 'Remotion project (zip): npm i, then npx remotion studio src/index.ts',
      kind,
      fonts,
      ...(made.leftOut.length ? { lossy: made.leftOut } : {}),
    },
  }
}

/** the HyperFrames video composition (docs/spec/video.md, 5 and 6) */
async function hyperframes(call: ExportCall): Promise<Produced> {
  const { input, to, output, ctx } = call
  const written = to === 'hyperframes' ? dialogName(call, 'zip') : output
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

function warnNotEmbedded(ctx: CommandContext, families: string[]): void {
  if (families.length)
    ctx.warn({
      code: 'fonts_not_embedded',
      message: `not embedded, so other devices may show another font: ${families.join(', ')}`,
    })
}

function warnFonts(ctx: CommandContext, fonts: FontReport): void {
  const warning = missingFontWarning(fonts)
  if (warning) ctx.warn(warning)
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const DESIGN_EXPORTS_WARNING_CODES = [
  'animations_changed',
  'slide_timeline_as_clicks',
  'slides_beyond_clicks',
  'chart_workbooks_replaced',
  'elements_skipped',
  'fonts_in_picture',
  'fonts_not_embedded',
  'html_folder',
  'form_unsent',
  'cta_no_target',
  'option_ignored',
  'pages_scaled',
  'settings_left_out',
  'pictures_not_converted',
  'smartart_as_shapes',
  'fly_through_not_in_pptx',
  'recording_not_in_pptx',
  'svg_pages_zip',
  'missing_alt',
  'text_in_picture',
  'video_parts_dropped',
] as const
