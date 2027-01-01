// SPDX-License-Identifier: Apache-2.0
import { mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { checkResult, excerpt, type IssueDraft } from '../check'
import { checkDeck, CONTRAST_CHECKS } from '@gladoffice/artboard/agent/accessibility'
import {
  applyDesignOps,
  assertNotOverNewer,
  newErrors,
  touchedIds,
  newNotes,
  readNoteIssues,
  readNoteWarnings,
  type GladReadNotes,
  blankDesign,
  checkDesign,
  describeDesign,
  DESIGN_CHECKS,
  designFromTemplate,
  withPictures,
  parseDesign,
  readDesignFile,
  saveDesign,
  serializeDesign,
  scriptFontHint,
  writesFolder,
  type ArtboardDocument,
  type ElementSummary,
  type PageSummary,
} from '../formats/design'
import {
  applyTemplateTo,
  asScenes,
  searchTemplates,
  templateFlag,
  templateOf,
  warnMissingImages,
  writeContentTo,
} from '../formats/design-templates'
import { templateQuery } from '@gladoffice/artboard/agent/templates'
import type { IgnoredField } from '@gladoffice/artboard/agent/content'
import { describeMasters, hasMasters } from '@gladoffice/artboard/agent/master-ops'
import { readTexts } from '@gladoffice/artboard/agent/text-ops'
import { critiqueWithFixes } from '@gladoffice/artboard/agent/design-fix'
import { cliLayouter } from '../formats/font-layouter'
import { pageTexts, reviewErrors } from '@gladoffice/artboard/agent/design-review'
import { reviewDetail } from '../review'
import { overlayPng } from '../formats/design-overlay'
import {
  inlinePictureSources,
  ORIENTATIONS,
  PICTURE_SEARCH_KINDS,
  PictureSourceError,
  searchLibrary,
} from '../formats/pictures'
import { PICTURE_TYPES } from '@gladoffice/templates/picture-records'
import { outputDirectory } from '../formats/render'
import { AudioSourceError, addTemplateMusic, readAudioSources } from '../formats/design-audio'
import { templateMusic } from '@gladoffice/artboard/utils/template-sound'
import type { AudioClip } from '@gladoffice/artboard/types'
import { SubtitleSourceError, readSubtitleFiles } from '../formats/design-captions'
import { motionHints, videoHints, videoOutline, videoSize } from '../formats/design-video'
import { assertAllowed, isGladFolder, resolveInput, resolveOutput, writeChecked } from '../fs'
import { inPlaceOutput } from '../in-place-output'
import { pack, unpack } from './design-pack'
import { embedFontsFlag } from '../embed-fonts'
import { embedFontsInto, fontsField } from '../formats/font-embed'
import { RESEND, opSuggestion, type OpFailure } from '../op-errors'
import { pinnedFailure, runApplyBatch } from '../batch'
import { pictureLibrary, geoReader, readSvgAsset } from '../resources'
import { mapContext } from '@gladoffice/artboard/agent/map-context'
import { prepareFlyThroughPresets } from '@gladoffice/artboard/agent/fly-through-ops'
import {
  aliasedDetail,
  canonicalOps,
  parseOpsArray,
  readOpsInput,
  warnUnknownFields,
} from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult, unavailable } from '../result'
import { KINDS } from './design'
import { styleText } from './guide-run'
import { designMdDesign, designMdError, readDesignMd } from '../formats/design-md'
import { outsideApp } from '../surface'
import { designFieldFailure } from '../formats/design-batch'
import { designCutouts } from '../formats/design-cutouts'
import { designLogos } from '../formats/design-logos'
import { designOutlines } from '../formats/design-outlines'
import { designPhotos } from '../formats/design-photos'
import { watchedClips } from '../formats/design-zooms'
import { fillMediaLengths, opMediaLengths } from '@gladoffice/artboard/media/probe'
import { isDocInfoOp } from '../formats/doc-info'
import { cleanDocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'

const VERBS = [
  'read',
  'apply',
  'check',
  'create',
  'search',
  'pictures',
  'apply-template',
  'write',
  'pack',
  'unpack',
]

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  switch (verb) {
    case 'read':
      return read(file, args, ctx)
    case 'apply':
      return apply(file, args, ctx)
    case 'check':
      return check(file, args, ctx)
    case 'create':
      return create(args, ctx)
    case 'search':
      return search(file, args, ctx)
    case 'pictures':
      return pictures(args.positionals.slice(1).join(' '), args)
    case 'apply-template':
      return applyTemplate(file, args, ctx)
    case 'write':
      return write(file, args, ctx)
    case 'pack':
      return pack(file, args.positionals[2], args, ctx)
    case 'unpack':
      return unpack(file, args.positionals[2], ctx)
    default:
      throw new CliError(
        EXIT.usage,
        `expected "design ${VERBS.join('|')}"`,
        { supported: VERBS },
        {
          reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
          suggestion: 'run `gladoffice help design`',
        },
      )
  }
}

/** The design at `file`; a newer minor and the values the reader reset are the result's warnings. */
async function load(
  file: string | undefined,
  ctx: CommandContext,
): Promise<{ path: string; doc: ArtboardDocument; notes: GladReadNotes }> {
  const path = resolveInput(file, ctx)
  const notes = newNotes()
  const doc = await readDesignFile(path, path, notes)
  for (const warning of readNoteWarnings(path, notes)) ctx.warn(warning)
  return { path, doc, notes }
}

/** `--page`: a 0-based page of the document, or undefined */
function pageFlag(args: ParsedArgs, doc: ArtboardDocument): number | undefined {
  const rawPage = flagString(args, 'page')
  if (rawPage === undefined) return undefined
  const only = Number(rawPage)
  if (!Number.isInteger(only) || only < 0 || only >= doc.pages.length) {
    throw new CliError(
      EXIT.usage,
      `--page out of range (0-${doc.pages.length - 1})`,
      { valid_range: [0, doc.pages.length - 1] },
      { reason: 'out_of_range' },
    )
  }
  return only
}

async function read(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, doc } = await load(file, ctx)
  if (flagBool(args, 'masters')) return readMasters(path, doc, args)
  const only = pageFlag(args, doc)
  if (flagBool(args, 'texts')) {
    const texts = readTexts(doc, only).texts
    return { summary: `${basename(path)}: ${texts.length} texts`, detail: { texts } }
  }
  const summary = describeDesign(doc, only)
  const head = `${basename(path)}: "${summary.name}", ${summary.kind}, ${summary.width}x${summary.height}, ${summary.pageCount} page(s), ${summary.elementCount} element(s)${summary.fields.length ? `, fields: ${summary.fields.join(', ')}` : ''}`
  // the outline is the human output; --json carries the same as detail, with each family's
  // embedding status and the stored setting (docs/spec/font-embedding.md, 6)
  if (flagBool(args, 'json'))
    return {
      summary: head,
      detail: {
        ...summary,
        fonts: await fontsField(await serializeDesign(doc), 'glad'),
        // the document's Info (docs/spec/document-info.md, CLI and MCP)
        info: cleanDocInfo(doc.info ?? {}),
      },
    }
  const { used } = summary
  const uses = used ? ['  what the pages use:', ...used.pages.map((line) => `    ${line}`)] : []
  return {
    summary: [head, ...outline(summary.pages), ...videoOutline(summary), ...uses].join('\n'),
  }
}

/** `read --masters`: a deck's master and layout pages (docs/spec/agent-editors.md, Slide masters and layouts) */
function readMasters(path: string, doc: ArtboardDocument, args: ParsedArgs): CommandResult {
  if (!hasMasters(doc))
    throw new CliError(EXIT.usage, '--masters: only a deck (Slides) has slide masters', undefined, {
      reason: 'invalid_argument',
    })
  const all = describeMasters(doc)
  const only = flagString(args, 'page')
  const masters = only === undefined ? all : all.filter((m) => m.index === Number(only))
  if (!masters.length)
    throw new CliError(
      EXIT.usage,
      `--page out of range (0-${all.length - 1})`,
      { valid_range: [0, all.length - 1] },
      { reason: 'out_of_range' },
    )
  const head = `${basename(path)}: "${doc.name}", ${all.length - 1} layout(s) on its slide master`
  if (flagBool(args, 'json')) return { summary: head, detail: { name: doc.name, masters } }
  // each page's outline, with its placeholders and, for a layout, the slides on it
  const lines = masters.flatMap((m) => {
    const [top, ...elements] = outline([
      { ...m, name: `${m.name}${m.layout ? ` [${m.layout}]` : ''}` } as unknown as PageSummary,
    ])
    const roles = m.elements.flatMap((e) => (e.placeholder ? [e.placeholder] : []))
    const facts = [
      `placeholders: ${roles.join(', ') || 'none'}`,
      ...(m.slides ? [`slides: ${m.slides.join(', ') || 'none'}`] : []),
    ]
    return [top!, `    ${facts.join('; ')}`, ...elements]
  })
  return { summary: [head, ...lines].join('\n') }
}

function outline(pages: PageSummary[]): string[] {
  const lines: string[] = []
  const fill = (f: unknown) => (typeof f === 'string' ? f : 'gradient')
  const walk = (els: ElementSummary[], depth: number) => {
    for (const el of els) {
      const parts = [
        `${'  '.repeat(depth)}${el.id} ${el.type}${el.shape ? ` ${el.shape}` : ''}`,
        `at ${el.x},${el.y} size ${el.width}x${el.height}${el.rotation ? ` rot ${el.rotation}` : ''}`,
      ]
      if (el.text !== undefined) parts.push(JSON.stringify(el.text), `${el.font} ${el.color}`)
      if (el.fill !== undefined) parts.push(`fill ${fill(el.fill)}`)
      if (el.stroke) parts.push(`stroke ${el.stroke}`)
      if (el.src) parts.push(el.src)
      lines.push(`    ${parts.join('  ')}`)
      if (el.children) walk(el.children, depth + 1)
    }
  }
  for (const p of pages) {
    lines.push(
      `  page ${p.index} (${p.id})${p.name ? ` "${p.name}"` : ''}${p.height ? ` height ${p.height}` : ''} background ${fill(p.background)}`,
    )
    walk(p.elements, 0)
  }
  return lines
}

async function apply(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, doc, notes } = await load(file, ctx)
  const { text, source } = readOpsInput(args, ctx)
  const { ops, aliased } = await canonicalOps(parseOpsArray(text, source, ctx.warn), 'design')
  const {
    outcome: result,
    applied,
    done,
  } = await runApplyBatch(args, ops, (some) => attemptDesignOps(doc, some, ctx), designSuggestion)
  // setDocumentInfo is an op of the design catalog (docs/spec/document-info.md, Agents)
  const info = ops.some(isDocInfoOp)
  const issues = checkDesign(result.doc)
  const errors = issues.filter((i) => i.level === 'error')
  const check = {
    errors: errors.length,
    warnings: issues.length - errors.length,
    ...(issues.length ? { first: issues.slice(0, 5).map((i) => i.message) } : {}),
  }
  const detail = {
    ops: ops.length,
    ...aliasedDetail(aliased),
    records: result.records,
    check,
    ...(info ? { info: cleanDocInfo(result.doc.info ?? {}) } : {}),
  }
  if (flagBool(args, 'dry-run')) {
    return done({ summary: `dry run: ${applied} op(s) validated, nothing written`, detail })
  }
  // the ops must not make the design invalid; errors it already had may stay
  const before = checkDesign(doc).flatMap((i) => (i.level === 'error' ? [i.message] : []))
  const fresh = newErrors(
    before,
    errors.map((i) => i.message),
    touchedIds(ops, result.records),
  )
  if (fresh.length)
    throw new CliError(
      EXIT.usage,
      `the ops leave the design invalid: ${fresh[0]}`,
      { ...detail, check: { ...check, new: fresh.slice(0, 10) } },
      {
        reason: 'op_rejected',
        suggestion: withFontHint('fix the ops; --dry-run shows the verdict', fresh),
      },
    )
  const output = inPlaceOutput(args, ctx, path)
  assertNotOverNewer(notes, path, output)
  await saveDesign(output, result.doc, writesFolder(output, isGladFolder(path)))
  return done({
    summary: `applied ${applied} op(s) to ${basename(output)}${errors.length ? `; ${errors.length} validation error(s), see detail.check` : ''}`,
    outputPath: output,
    detail: { ...detail, hint: 'run `gladoffice design read` to confirm the result' },
  })
}

/**
 * One run of the design ops over `ops`: picture, subtitle and audio files read into their
 * ops first (a missing one rejects that op), then the shared executor.
 */
async function attemptDesignOps(doc: ArtboardDocument, ops: unknown[], ctx: CommandContext) {
  const missing = (index: number, op: string, error: string) => ({
    failure: { index, op, code: 'file_not_found' as const, message: error },
  })
  try {
    // an image src may name a picture file or a library picture: embedded here
    ops = inlinePictureSources(ops, ctx, pictureLibrary())
    // a video's subtitle files, read into their setCaptions ops (docs/spec/video.md, 10)
    ops = readSubtitleFiles(ops, ctx)
    // a video's audio files and library pieces, read before the batch runs
    const audio = await readAudioSources(ops, ctx, doc)
    // a field the op's schema does not name is refused, not dropped
    const unknownField = designFieldFailure(ops)
    if (unknownField) return { failure: unknownField }
    // a video's narration, spoken before the batch runs (docs/spec/tts.md, 9)
    const speech = ops.some((op) => (op as { op?: unknown } | null)?.op === 'tts')
      ? await (await import('../formats/speech')).readSpeech(ops, ctx.env)
      : undefined
    // the video's speech as captions, transcribed before the batch runs (docs/spec/stt.md, 5)
    const transcripts = ops.some(
      (op) => (op as { op?: unknown } | null)?.op === 'transcribeCaptions',
    )
      ? await (await import('../formats/transcription')).readTranscripts(ops, doc, ctx.env)
      : undefined
    // a fly-through's layer preset copies its SVGs from the checkout's asset library (fly-through.md 12.7)
    const flyThroughPresets = await prepareFlyThroughPresets(ops, readSvgAsset)
    const pictures = await designCutouts(ops, doc, ctx)
    if ('failure' in pictures) return { failure: pictures.failure }
    const outlines = await designOutlines(ops, doc, ctx.env)
    const logos = await designLogos(ops, ctx)
    if ('failure' in logos) return { failure: logos.failure }
    const photos = await designPhotos(ops, ctx)
    if ('failure' in photos) return { failure: photos.failure }
    const zooms = await watchedClips(ops, doc, ctx.env)
    if ('failure' in zooms) return { failure: zooms.failure }
    // the maps' data, read from the checkout's geo pack (docs/spec/map-element.md, 5)
    const map = await mapContext(ops, doc, geoReader(ctx.env))
    const mediaLengths = await opMediaLengths(ops)
    const r = applyDesignOps(doc, ops, {
      ...pictures,
      ...outlines,
      ...logos,
      ...photos,
      ...zooms,
      ...map,
      audio,
      mediaLengths,
      designMd: designMdDesign,
      ...(speech ? { speech } : {}),
      ...(transcripts ? { transcripts } : {}),
      ...(flyThroughPresets ? { flyThroughPresets } : {}),
    })
    if ('failure' in r) return { failure: r.failure }
    // a video file the ops added gets its length, as Insert › Video reads it (video.md 11)
    await fillMediaLengths(r.doc, mediaLengths)
    return { ok: r }
  } catch (err) {
    if (err instanceof PictureSourceError) return missing(err.index, err.op, err.message)
    if (err instanceof SubtitleSourceError) return missing(err.index, 'setCaptions', err.message)
    if (err instanceof AudioSourceError) return missing(err.index, err.op, err.message)
    const failure = pinnedFailure(err)
    if (failure) return { failure }
    throw err
  }
}

function designSuggestion(f: OpFailure): string {
  if (f.code !== 'file_not_found') return opSuggestion(f, 'design')
  if (f.op === 'setCaptions') return `give the path of an .srt or .vtt file, or cues, ${RESEND}`
  if (f.op === 'addPhotos')
    return `give the path of an image or sound file, or a library picture or music piece id, ${RESEND}`
  if (f.op === 'addAudioClip')
    return `give the path of an audio file, a piece id from \`gladoffice music search\`, or a built-in sound, ${RESEND}`
  return `give the path of an image file, or an id from \`gladoffice design pictures\`, ${RESEND}`
}

async function check(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const path = resolveInput(file, ctx)
  let doc: ArtboardDocument
  const notes = newNotes()
  try {
    doc = await readDesignFile(path, path, notes)
  } catch (err) {
    return checkResult(
      path,
      [{ code: 'parse', level: 'error', path: 'document', message: (err as Error).message }],
      DESIGN_CHECKS,
    )
  }
  const only = pageFlag(args, doc)
  const { issues, motion, drafts } = await designFindings(path, doc, notes, only, ctx)
  const result = checkResult(path, drafts, DESIGN_CHECKS, CRITIC_NOTE)
  const { designFontAvailability } = await import('../formats/design-render')
  const availability = await designFontAvailability(
    ctx.env,
    only === undefined ? doc : { ...doc, pages: [doc.pages[only]!] },
  )
  result.detail = { ...result.detail, fonts: availability.report }
  result.summary += '\nFont names were checked against the design catalogue.'
  for (const { family, fallback } of availability.report.missing)
    result.summary += ` This machine cannot render ${family}; export will use ${fallback}.`
  if (availability.report.missing.length)
    result.summary += ' Use `guide design fonts` to list locally renderable families.'
  if (!availability.checked)
    result.summary += ' A local Chrome, Chromium or Edge is needed to check installed fonts.'
  if (motion.measures) result.detail = { ...result.detail, motion: motion.measures }
  const fonts = scriptFontHint(drafts.map((d) => d.message))
  if (fonts) result.detail = { ...result.detail, script_fonts: fonts }
  // the design review's fact check (docs/spec/ai.md, Design review)
  const errors =
    drafts.filter((d) => d.level === 'error' && !('mark' in d)).length + reviewErrors(issues)
  result.detail = { ...result.detail, ...reviewDetail(args, ctx, pageTexts(doc), errors) }
  const dir = flagString(args, 'overlay')
  if (dir !== undefined) {
    const out = outputDirectory(dir, ctx)
    mkdirSync(out, { recursive: true })
    const stem = basename(path).replace(/\.[^.]+$/, '')
    // the page asked for is drawn even without findings
    const pages =
      only !== undefined
        ? [only]
        : [...new Set(issues.map((i) => i.page))].sort((a, b) => a - b).slice(0, 4)
    const files: { page: number; path: string }[] = []
    for (const page of pages) {
      // each file checked itself: a link already at that name may point out of the roots
      const target = assertAllowed(join(out, `${stem}-check-p${page}.png`), ctx.env, 'write')
      await writeChecked(target, overlayPng(doc, page, issues))
      files.push({ page, path: target })
    }
    result.detail = { ...result.detail, files }
    result.outputPath = out
  }
  return result
}

/** what `design check` finds in a design; `design write` counts the same (docs/spec/ai.md, Writing it out) */
async function designFindings(
  path: string,
  doc: ArtboardDocument,
  notes: GladReadNotes,
  only: number | undefined,
  ctx: CommandContext,
) {
  // the critic (docs/spec/agent-editors.md, Design critic), measured with the GladOffice
  // fonts' advances where the files are here, else the estimate
  const issues = critiqueWithFixes(doc, {
    layouter: await cliLayouter(ctx.env),
    estimate: true,
    ...(only === undefined ? {} : { pages: [only] }),
  })
  const deck = doc.kind === 'deck'
  // a video's motion (docs/spec/motion/checker.md)
  const motion = motionHints(doc, ctx.env)
  const drafts: IssueDraft[] = [
    // a video's timeline (docs/spec/video.md, 6) and its clips (11, Clips from outside); what
    // reading the file reset, and a newer minor (design.md, Resets are named, Forward safety)
    ...[
      ...readNoteIssues(path, doc, notes),
      ...videoHints(doc),
      ...motion.issues,
      ...(await mediaHints(doc)),
    ].filter((i) => only === undefined || i.path === 'document' || i.path === `page ${only}`),
    // with a page, the validator's findings of other pages stay out
    ...checkDesign(doc).filter(
      (i) => only === undefined || i.path === 'document' || i.path === `page ${only}`,
    ),
    ...issues.map((i) => ({
      code: i.check,
      level: i.severity === 'warn' ? ('warning' as const) : i.severity,
      path: `page ${i.page}`,
      message: i.message,
      mark: i.n,
      ids: i.ids,
      box: i.box,
      // the critic is shared with the app, whose tools its advice may name
      fix: i.fix && outsideApp(i.fix, 'cli'),
      ...(i.ops ? { ops: i.ops } : {}),
      ...(deck && CONTRAST_CHECKS.has(i.check) && !doc.pages[i.page]?.hidden
        ? { accessibility: true as const }
        : {}),
    })),
    ...(deck ? checkDeck(doc) : [])
      .filter(({ page }) => only === undefined || page === only)
      .map(({ rule, page, ids, message, text, fix }) => ({
        code: rule,
        level: 'info' as const,
        accessibility: true as const,
        path: `page ${page}`,
        ...(ids.length ? { ids } : {}),
        message,
        ...(text ? { context: excerpt(text, 80) } : {}),
        ...(fix ? { suggest: fix } : {}),
      })),
  ]
  return { issues, motion, drafts }
}

/** the codes `design check` gives a clip (docs/spec/video.md, 11, Clips from outside) */
export const MEDIA_ISSUE_CODES = ['media_clip', 'media_size'] as const

/**
 * Each video and audio clip (docs/spec/video.md, 11, Clips from outside): its length, size,
 * sound and bytes as an info line, which says its frames are not checked; a warning when its
 * file is over the media budget.
 */
async function mediaHints(doc: ArtboardDocument): Promise<IssueDraft[]> {
  const { MEDIA_BUDGET, mediaClipMessage, mediaClips, overMediaBudget } =
    await import('@gladoffice/artboard/agent/media-report')
  return (await mediaClips(doc)).map((c) => {
    const over = overMediaBudget(c)
    return {
      code: over ? 'media_size' : 'media_clip',
      level: over ? 'warning' : 'info',
      path: `page ${c.page}`,
      message: over
        ? `${mediaClipMessage(c)}; its file is over the ${MEDIA_BUDGET} a clip may have`
        : mediaClipMessage(c),
      ids: [c.id],
      ...(over
        ? { fix: 'compress or trim the file before you add it (a lower resolution or bit rate)' }
        : {}),
    }
  })
}

const CRITIC_NOTE =
  'Layout findings measure text with per-script estimates (the app measures with the real fonts and the pixels behind text); mark numbers the --overlay boxes, box is [x, y, w, h] in page px.'

async function create(args: ParsedArgs, ctx: CommandContext): Promise<CommandResult> {
  const template = flagString(args, 'template')
  const namedKind = flagString(args, 'kind')
  const kind = namedKind === 'website' ? 'site' : namedKind
  // a new video without a size is 16:9 (docs/spec/video.md, 1)
  const blank =
    kind === 'video' && template === undefined
      ? videoSize(flagString(args, 'blank') ?? '16:9')
      : flagString(args, 'blank')
  const data = flagString(args, 'data')
  const sources = [template, data === undefined ? blank : flagString(args, 'blank'), data]
  const given = sources.filter((s) => s !== undefined).length
  if (given !== 1 || (data !== undefined && kind !== undefined && kind !== 'video')) {
    const message =
      given === 1 ? '--data makes a video' : 'give exactly one of --template, --blank or --data'
    throw new CliError(EXIT.usage, message, undefined, {
      reason: given ? 'invalid_argument' : 'missing_argument',
    })
  }
  if (kind !== undefined && !KINDS.includes(kind)) {
    throw new CliError(EXIT.usage, `--kind must be one of ${KINDS.join(', ')}`, undefined, {
      reason: 'invalid_argument',
    })
  }
  // read before anything is written: an unknown style id fails naming the closest ones
  const style = flagString(args, 'style')
  const stylePrompt =
    style === undefined
      ? undefined
      : await styleText(
          style,
          { prompt: true, lang: 'en', kind: kind === 'deck' ? 'deck' : undefined },
          ctx,
        )
  const designMd = readDesignMd(args, ctx)
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
  })
  const name = flagString(args, 'name')
  let doc: ArtboardDocument
  const detail: Record<string, unknown> = stylePrompt === undefined ? {} : { style, stylePrompt }
  if (template !== undefined) {
    const t = asScenes(await withPictures(await templateOf(template, ctx), ctx.env), kind)
    const made = designFromTemplate(t)
    doc = made.doc
    if (name) doc.name = name
    if (kind) doc.kind = kind as ArtboardDocument['kind']
    detail.template = t.id
    // a video template's library music, rendered into the file (docs/spec/video.md, 1)
    if (doc.kind === 'video') await withTemplateMusic(doc, templateMusic(t), detail, ctx)
    if (made.missingAssets.length) detail.missingAssets = made.missingAssets
    warnMissingImages(detail, ctx)
  } else if (data !== undefined) {
    const { filmFromData } = await import('../formats/data-film')
    const film = await filmFromData(data, ctx)
    doc = film.doc
    if (name) doc.name = name
    Object.assign(detail, film.detail)
  } else {
    doc = blankDesign(blank!, name, kind as ArtboardDocument['kind'] | undefined)
  }
  // a project's DESIGN.md as the design (docs/spec/stylepick.md 8.1)
  if (designMd !== undefined) {
    try {
      doc = designMdDesign(doc, designMd)
    } catch (err) {
      throw new CliError(EXIT.usage, `--design-md: ${designMdError(err)}`, undefined, {
        reason: 'invalid_argument',
      })
    }
    detail.designMd = doc.design?.items
  }
  await saveDesign(output, doc, writesFolder(output, false))
  const s = describeDesign(doc)
  return {
    summary: `created ${basename(output)} (${s.width}x${s.height}, ${s.pageCount} page(s), ${s.elementCount} element(s))`,
    outputPath: output,
    detail: {
      ...detail,
      name: s.name,
      kind: s.kind,
      width: s.width,
      height: s.height,
      pages: s.pageCount,
      elements: s.elementCount,
      fields: s.fields,
      hint: `${stylePrompt === undefined ? '' : 'design in the style of detail.stylePrompt; '}run \`gladoffice design read\` for the element ids, then \`gladoffice design apply\``,
    },
  }
}

/**
 * write the changed design in place or to --out; with --dry-run nothing is written, and a
 * newer minor is never written in place
 */
async function save(
  path: string,
  notes: GladReadNotes,
  doc: ArtboardDocument,
  args: ParsedArgs,
  ctx: CommandContext,
) {
  const output = inPlaceOutput(args, ctx, path)
  const errors = checkDesign(doc).filter((i) => i.level === 'error')
  const dry = flagBool(args, 'dry-run')
  // --embed-fonts: the chosen fonts go into the saved .glad (docs/spec/font-embedding.md, 6)
  const fonts = embedFontsFlag(args)
  if (!dry) {
    assertNotOverNewer(notes, path, output)
    const embedded = fonts
      ? await parseDesign(
          (await embedFontsInto(await serializeDesign(doc), 'glad', fonts, ctx)).bytes,
          output,
        )
      : doc
    await saveDesign(output, embedded, writesFolder(output, isGladFolder(path)))
  }
  return { output, dry, errors: errors.length, check: checkReport(errors) }
}

/** a template tool's answer under --dry-run: the same report, nothing written */
function dryRun(result: CommandResult, dry: boolean): CommandResult {
  if (!dry) return result
  const { outputPath: _written, ...rest } = result
  return {
    ...rest,
    summary: `dry run: ${result.summary}, nothing written`,
    detail: { ...result.detail, dry_run: true },
  }
}

/** The written file's check errors: a template tool whose result does not validate is partial, not ok. */
function checkReport(errors: { message: string }[]) {
  return errors.length
    ? {
        errors: errors.length,
        issues: errors.slice(0, 10).map((e) => e.message),
        hint: 'run `gladoffice design check` for every issue, then fix them with design apply',
      }
    : { errors: 0 }
}

/**
 * The partial status, and what the summary adds, when the written file does not validate
 * or some content found no slot (`detail.unplaced`).
 */
function checkOutcome(errors: number, detail: Record<string, unknown>) {
  const unplaced = Array.isArray(detail.unplaced)
    ? (detail.unplaced as { texts: unknown[] }[]).reduce((sum, u) => sum + u.texts.length, 0)
    : 0
  const empty = Array.isArray(detail.emptySections) ? detail.emptySections.length : 0
  const { count: samples = 0 } = (detail.sampleText ?? {}) as { count?: number }
  const notes = [
    ...(unplaced ? [`${unplaced} text(s) found no slot (detail.unplaced)`] : []),
    ...(samples
      ? [
          `${samples} sample text(s) of the template still in place (detail.sampleText: replace or remove them)`,
        ]
      : []),
    ...(empty ? [`${empty} template section(s) left without text (detail.emptySections)`] : []),
    ...(errors ? [`${errors} check error(s)`] : []),
  ]
  return notes.length
    ? { status: 'partial' as const, note: `, with ${notes.join(' and ')}` }
    : { status: 'ok' as const, note: '' }
}

/** a page of a hit by its role and what it is made for: "content(3 items)" */
const pageText = (role: string | null, entries: object | null | undefined) =>
  (role ?? '-') +
  (entries
    ? `(${Object.entries(entries)
        .map(([kind, n]) => `${n} ${kind}`)
        .join(', ')})`
    : '')

async function search(
  query: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const q = templateQuery({
    query,
    category: flagString(args, 'category'),
    kind: flagString(args, 'kind'),
    limit: flagString(args, 'limit'),
    lang: flagString(args, 'lang'),
  })
  if (typeof q === 'string')
    throw new CliError(EXIT.usage, q, undefined, {
      reason: query === undefined ? 'missing_argument' : 'invalid_argument',
    })
  const { hits, hint } = await searchTemplates(q, (id) => templateOf(id, ctx), ctx.env)
  return {
    summary: hits.length
      ? [
          `${hits.length} template(s):`,
          ...hits.map(
            (h) =>
              `  ${h.id}  "${h.name}" ${h.category} ${h.width}x${h.height}, ${h.pages} page(s)${h.pageRoles ? `: ${h.pageRoles.map((r, i) => pageText(r, h.pageEntries?.[i])).join(' ')}` : ''}`,
          ),
        ].join('\n')
      : 'no template matched: try fewer or other words',
    detail: {
      hits,
      // the one-page steer comes first: it is why the hits may not fit
      hint: `${hint ? `${hint}; otherwise ` : ''}apply one with \`gladoffice design apply-template\`, or lay out content with \`gladoffice design write --template <id>\``,
    },
  }
}

async function pictures(query: string, args: ParsedArgs): Promise<CommandResult> {
  const files = pictureLibrary()
  if (!files)
    throw unavailable('this installation has no picture library', 'library:pictures', {
      suggestion: "use the user's own picture files",
    })
  if (!query.trim())
    throw new CliError(EXIT.usage, 'give a topic to search pictures for', undefined, {
      reason: 'missing_argument',
    })
  const rawLimit = flagString(args, 'limit')
  const limit = rawLimit === undefined ? 8 : Number(rawLimit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 20)
    throw new CliError(EXIT.usage, '--limit must be a whole number from 1 to 20', undefined, {
      reason: 'invalid_argument',
    })
  const orientation = flagString(args, 'orientation')
  if (orientation !== undefined && !(ORIENTATIONS as readonly string[]).includes(orientation))
    throw new CliError(
      EXIT.usage,
      `--orientation must be one of: ${ORIENTATIONS.join(', ')}`,
      { supported: ORIENTATIONS },
      { reason: 'invalid_argument' },
    )
  // a bare --type (no value) is refused too, not read as no filter
  const type = args.flags.type
  if (type !== undefined && !(PICTURE_TYPES as readonly unknown[]).includes(type))
    throw new CliError(
      EXIT.usage,
      `--type must be one of: ${PICTURE_TYPES.join(', ')}`,
      { supported: PICTURE_TYPES },
      { reason: type === true ? 'missing_argument' : 'invalid_argument' },
    )
  const kind = flagString(args, 'kind')
  if (kind !== undefined && !(PICTURE_SEARCH_KINDS as readonly string[]).includes(kind))
    throw new CliError(
      EXIT.usage,
      `--kind must be one of: ${PICTURE_SEARCH_KINDS.join(', ')}`,
      { supported: PICTURE_SEARCH_KINDS },
      { reason: 'invalid_argument' },
    )
  const rawAspect = flagString(args, 'aspect')
  const aspect = rawAspect === undefined ? undefined : aspectOf(rawAspect)
  if (aspect === null)
    throw new CliError(EXIT.usage, '--aspect is width/height: 1.5, 16:9 or 4/3', undefined, {
      reason: 'invalid_argument',
    })
  const { pictures, previews } = await searchLibrary(files, query, {
    limit,
    ...(orientation ? { orientation: orientation as (typeof ORIENTATIONS)[number] } : {}),
    ...(aspect ? { aspect } : {}),
    ...(kind ? { kind: kind as (typeof PICTURE_SEARCH_KINDS)[number] } : {}),
    ...(typeof type === 'string' ? { type } : {}),
  })
  return {
    summary: pictures.length
      ? [
          `${pictures.length} picture(s):`,
          ...pictures.map(
            (p) =>
              `  ${p.id}  ${p.kind}${p.width ? ` ${p.width}x${p.height}` : ''} aspect ${p.aspect}${p.subject ? ` ${p.subject}` : ''}${p.description ? `: ${p.description}` : ''}\n    ${p.path}`,
          ),
        ].join('\n')
      : 'no picture matched: try other or more general words, or English ones (food, flowers, office)',
    detail: {
      pictures,
      ...(flagBool(args, 'previews') ? { previews } : {}),
      hint: "put one in with its path: slides addPicture's bytes, or a design image's src in `gladoffice design apply` (the id works there too)",
    },
  }
}

/** width / height from 1.5, 16:9 or 4/3; null when it is none */
function aspectOf(text: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(?:[:/x]\s*(\d+(?:\.\d+)?))?\s*$/.exec(text)
  const value = m ? Number(m[1]) / (m[2] ? Number(m[2]) : 1) : NaN
  return Number.isFinite(value) && value > 0 ? value : null
}

/** a template's library music rendered into `doc`; a piece left out warns and is named */
async function withTemplateMusic(
  doc: ArtboardDocument,
  music: readonly AudioClip[],
  detail: Record<string, unknown>,
  ctx: CommandContext,
) {
  const leftOut = await addTemplateMusic(doc, music, ctx.env)
  if (!leftOut.length) return
  detail.musicLeftOut = leftOut
  ctx.warn({
    code: 'music_missing',
    message: `${leftOut.length} music library piece(s) of the template could not be rendered and were left out`,
    suggestion:
      'add music with addAudioClip { "track": "music", "piece": "<id>" } (music search lists pieces)',
  })
}

async function applyTemplate(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, doc, notes } = await load(file, ctx)
  const template = await templateFlag(args, ctx)
  if (!template)
    throw new CliError(EXIT.usage, 'missing --template <id|file.json>', undefined, {
      reason: 'missing_argument',
    })
  const templatePage = flagString(args, 'template-page')
  const page = flagString(args, 'page')
  const layout = flagBool(args, 'layout')
  // a page named without what to do with it never applies the whole template instead
  if (templatePage === undefined && page !== undefined && !layout)
    throw new CliError(EXIT.usage, '--page needs --template-page <n> or --layout', undefined, {
      reason: 'missing_argument',
    })
  const result = applyTemplateTo(
    doc,
    template,
    flagBool(args, 'sample-content'),
    templatePage === undefined && !layout ? undefined : { templatePage, page, layout },
  )
  warnMissingImages(result.detail, ctx)
  await withTemplateMusic(result.doc, result.music ?? [], result.detail, ctx)
  const { output, dry, errors, check } = await save(path, notes, result.doc, args, ctx)
  const outcome = checkOutcome(errors, result.detail)
  return dryRun(
    {
      status: outcome.status,
      summary: `${dry ? 'would apply' : 'applied'} the template ${template.id ?? template.name} to ${basename(output)}${result.detail.keptContent ? ', keeping its content' : ''}${outcome.note}`,
      outputPath: output,
      detail: { template: template.id, ...result.detail, check },
    },
    dry,
  )
}

async function write(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, doc, notes } = await load(file, ctx)
  const { text, source } = readOpsInput(args, ctx, 'content')
  let input: unknown
  try {
    input = JSON.parse(text)
  } catch (err) {
    throw new CliError(
      EXIT.usage,
      `${source}: not valid JSON (${(err as Error).message})`,
      undefined,
      { reason: 'invalid_json' },
    )
  }
  const result = writeContentTo(doc, input, await templateFlag(args, ctx))
  warnMissingImages(result.detail, ctx)
  if (!Array.isArray(input)) warnUnknownFields(ctx.warn, input as object, ['pages'])
  // a field the format does not take is ignored, not refused: scripts send extra keys
  for (const f of (result.detail.ignored ?? []) as IgnoredField[])
    ctx.warn({
      code: 'unknown_field',
      message: f.message,
      ...(f.did_you_mean ? { suggestion: `use "${f.did_you_mean}"` } : {}),
    })
  for (const d of (result.detail.droppedLinks ?? []) as {
    page: number
    text: string
    to: string
  }[])
    ctx.warn({
      code: 'link_dropped',
      message: `page ${d.page}: the button "${d.text}" no longer linked to the template's page "${d.to}"`,
      suggestion: 'give the page a ctaLink (a URL or page:N)',
    })
  const { output, dry } = await save(path, notes, result.doc, args, ctx)
  // the findings `design check` gives the written file, read back, so the two agree
  const fresh = newNotes()
  const written = dry ? result.doc : await readDesignFile(output, output, fresh)
  const { drafts } = await designFindings(output, written, fresh, undefined, ctx)
  const counts = { errors: 0, warnings: 0, info: 0 }
  for (const d of drafts)
    counts[d.level === 'error' ? 'errors' : d.level === 'warning' ? 'warnings' : 'info']++
  const serious = drafts.filter((d) => d.level !== 'info')
  const check = {
    ...counts,
    ...(serious.length
      ? {
          issues: serious.slice(0, 10).map((d) => `${d.path}: ${d.message}`),
          hint: 'run `gladoffice design check` for every finding, then fix them with design apply',
        }
      : {}),
  }
  const outcome = checkOutcome(counts.errors, result.detail)
  const deck = typeof result.detail.slides === 'number'
  const count = deck ? result.detail.slides : result.detail.pages
  const unit = deck ? 'slide' : 'page'
  const { requested, added } = result.detail as { requested: number; added: number }
  const more = added > 0 ? ` (${requested} given, ${added} added for content that did not fit)` : ''
  return dryRun(
    {
      status: outcome.status,
      summary: `${dry ? 'would write' : 'wrote'} ${String(count)} ${unit}(s) to ${basename(output)}${more}${outcome.note}`,
      outputPath: output,
      detail: {
        ...result.detail,
        check,
        hint: `run \`gladoffice design read\` to see the ${unit}s${outcome.note ? '; detail.unplaced, detail.sampleText and detail.emptySections say what to mend' : ''}`,
      },
    },
    dry,
  )
}

/** A finding of a font that cannot draw a script names the families that can (set fontFamily). */
function withFontHint(suggestion: string, messages: readonly string[]): string {
  const hint = scriptFontHint(messages)
  return hint
    ? `set fontFamily on those texts to a family that draws the script; ${hint}`
    : suggestion
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const DESIGN_RUN_CODES = [
  'images_missing',
  'link_dropped',
  'music_missing',
  'parse',
] as const
