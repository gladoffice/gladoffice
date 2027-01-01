// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readDataText } from '../exports/data'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { exportedText } from '@gladoffice/docs-core/editor/headings'
import { PdfLoadError } from '@gladoffice/pdf2docx'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { csvChoiceFlags, csvToXlsx, sheetNameFromStem } from '../formats/csv'
import { convertPdf, pdfLoadCliError, pdfLossWarnings, type PdfTarget } from '../formats/pdf'
import { ocrForConversion } from '../formats/ocr-node'
import { legacySheetLoss } from '../formats/legacy-sheet'
import { convertLegacyWorkbook, sheetToCsv } from '../formats/xlsx'
import {
  htmlToMarkdown,
  markdownToDocx,
  markdownToHtml,
  renderMathInHtml,
  textLanguage,
} from '../formats/markdown'
import {
  closeDocument,
  documentHtml,
  notesInHtml,
  notesMarkdown,
  warnHiddenText,
  openDocument,
} from '../formats/docx'
import { parseMusic } from '../formats/music'
import {
  exportAbc,
  exportMidi,
  exportMusicXml,
  importAbc,
  importMidi,
  importMusicXml,
  serializeReadable,
  type InterchangeNote,
} from '@gladoffice/music-core'
import {
  extension,
  guardInputs,
  readInput,
  resolveInput,
  resolveOutput,
  writeChecked,
  writeCopy,
} from '../fs'
import type { CommandContext, CommandDef } from '../registry'
import { regionFlag } from '../region-flag'
import { CliError, EXIT } from '../result'
import { allRoutes, OFFICE_FAMILY } from './convert'
import { dedicatedFor } from '../exports/dedicated'
import { dialogName } from '../exports/dialog-name'
import { markupFlag } from '../exports/office-routes'
import { exportArea } from '../exports/routes'
import type { Produced } from '../exports/types'
import { hasLegacyMacros } from '@gladoffice/platform/compound-file'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { inRegion } from '../region-scope'
import { convertViewer, isViewerRoute } from '../formats/viewer-convert'
import { isBatch, runBatch, serialRunner, type BatchRunner } from './convert-batch'
import { poolSize, serveConversions, workerRunner, type PoolData } from './convert-pool'
import { isMainThread, parentPort, workerData } from 'node:worker_threads'
import { gladdocDocx, previousGladdoc, readGladdoc, writeGladdoc } from '../formats/gladdoc'
import { outputForm } from '../package-folder'
import { withOfficePassword } from '../formats/docx-password'
import { embedFontsFlag } from '../embed-fonts'
import { embedFontsInto, fontTarget, fontsReplacedWarning } from '../formats/font-embed'

/**
 * `convert <file> <output>`: two paths, no --to and no glob; the output's extension is
 * the target (a trailing separator is the folder form of a .gladdoc or .gladsheet).
 */
function inputAndOutput(args: ParsedArgs): { to: string; out: string } | undefined {
  const [, out, ...rest] = args.positionals
  if (out === undefined || rest.length || flagString(args, 'to') !== undefined) return undefined
  if (args.positionals.some((p) => /[*?]/.test(p))) return undefined
  return { to: extension(out.replace(/[\\/]+$/, '')), out }
}

export const run: CommandDef['run'] = async (args, ctx) => {
  if (args.flags.recipe !== undefined) return runRecipe(args, ctx)
  const pair = inputAndOutput(args)
  // several inputs, globs, a target per category or an --out folder: a batch
  // (docs/spec/conversions.md, Batch convert in the CLI and MCP)
  if (!pair && isBatch(args, ctx)) return runBatch(args, ctx, batchRunner(ctx))
  const input = resolveInput(args.positionals[0], ctx, 'any')
  const to = pair?.to || flagString(args, 'to')?.toLowerCase()
  if (!to)
    throw new CliError(EXIT.usage, 'missing --to <format>', undefined, {
      reason: 'missing_argument',
    })
  const out = pair?.out ?? flagString(args, 'out')
  const { output, detail } = await convertFile(input, to, out, args, ctx)
  return {
    summary: `converted ${basename(input)} → ${basename(output)}`,
    outputPath: output,
    detail,
  }
}

/** `--recipe`: a batch whatever the files, or without files the recipe's steps (conversions.md, 10.9) */
async function runRecipe(args: ParsedArgs, ctx: CommandContext) {
  const { recipeOf, recipeSteps } = await import('../formats/recipe')
  const recipe = recipeOf(args, ctx)!
  if (flagString(args, 'to') !== undefined)
    throw new CliError(EXIT.usage, '--to is part of the recipe', undefined, {
      reason: 'invalid_argument',
      suggestion: 'leave out --to, or add an export step to the recipe',
    })
  return args.positionals.length
    ? runBatch(args, ctx, batchRunner(ctx), recipe)
    : recipeSteps(recipe)
}

/**
 * Several files at once in worker threads (docs/spec/native-compute.md, Multi-core batch), or
 * one at a time: GLADOFFICE_CONVERT_JOBS sets how many (1 is one at a time). Workers start
 * only from the built module (`.mjs`): Node cannot start one from this TypeScript source.
 */
function batchRunner(ctx: CommandContext): BatchRunner {
  const asked = Number(ctx.env.GLADOFFICE_CONVERT_JOBS)
  const jobs = Number.isInteger(asked) && asked > 0 ? asked : poolSize()
  return jobs > 1 && import.meta.url.endsWith('.mjs')
    ? workerRunner(new URL(import.meta.url), ctx, jobs)
    : serialRunner(convertFile)
}

if (!isMainThread && (workerData as PoolData | undefined)?.gladofficeConvert)
  serveConversions(parentPort!, workerData as PoolData, convertFile)

/** One file by its route: refused when there is none, else written to `out` (default: beside it). */
async function convertFile(
  input: string,
  to: string,
  out: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<{ output: string; detail: Record<string, unknown> }> {
  guardInputs([input, ...(args.batch?.sources ?? [])])
  if (args.batch?.recipe)
    return (await import('../formats/recipe')).convertByRecipe(
      convertFile,
      input,
      to,
      out,
      args,
      ctx,
    )
  const from = extension(input)
  // only a Word document's PDF reads --markup; every other route would ignore it
  markupFlag(args, from === 'gladdoc' ? 'docx' : (OFFICE_FAMILY[from] ?? from))
  const targets = allRoutes()[from]
  if (!targets?.includes(to)) {
    throw new CliError(
      EXIT.usage,
      to === 'pdf'
        ? `cannot convert .${from} to .pdf: the CLI writes PDF from ${pdfSources()}`
        : `cannot convert .${from} to .${to}`,
      // the targets of this source; `guide export` lists every route
      { supported: targets ?? [] },
      {
        reason: 'unsupported',
        suggestion: refusalSuggestion(from, to, input),
      },
    )
  }
  let output = ''
  // --embed-fonts: the chosen fonts go into the written file (docs/spec/font-embedding.md, 6)
  const fonts = embedFontsFlag(args)
  const form = () => outputForm(out ?? '', output, flagBool(args, 'folder'))
  const plain = OFFICE_FAMILY[from]
  const make = () =>
    to === 'gladdoc'
      ? toGladdoc(input, output, form(), (docx) =>
          fonts ? embedFontsInto(docx, 'docx', fonts, ctx) : undefined,
        )
      : to === 'gladsheet'
        ? toGladsheet(input, output, form())
        : plain
          ? fromMacroFile(input, plain, to, output, args, ctx)
          : produce(input, from, to, output, args, ctx)
  // an encrypted Office file is converted from its package decrypted in memory
  const result = await withOfficePassword(input, flagString(args, 'password'), async (asked) => {
    // resolved before produce(), as the legacy-workbook route writes the output itself, and
    // after the password is checked, as it makes the output's folders
    output = resolveOutput(out, ctx, {
      fallback: join(dirname(input), `${basename(input, extname(input))}.${to}`),
      force: flagBool(args, 'force'),
      fresh: true,
    })
    const made = await make()
    return asked ? { ...made, detail: { ...made.detail, password_removed: true } } : made
  })
  if (result.detail.password_removed)
    ctx.warn({
      code: 'password_removed',
      message: `${basename(input)} is encrypted; the .${to} made from it has no password`,
    })
  // every route that drops a file's macros says so (docs/spec/conversions.md, 11)
  if (result.detail.macros_removed)
    ctx.warn({
      code: 'macros_removed',
      message: `the macros of ${basename(input)} are not kept in .${to}; they were never run`,
      ...(KEEPS_MACROS[from]
        ? { suggestion: `convert to .${KEEPS_MACROS[from]} to keep them` }
        : {}),
    })
  // a video export that fell back to WebM is written beside it as .webm
  const written = result.output ?? output
  let bytes = result.bytes
  const target = fontTarget(extension(written))
  if (fonts && target && to !== 'gladdoc') {
    // a route that wrote its file itself is embedded from what it wrote
    const embedded = await embedFontsInto(bytes ?? readInput(written), target, fonts, ctx)
    bytes = embedded.bytes
    result.detail = {
      ...result.detail,
      fonts: { embedded: embedded.embedded, kept: embedded.kept },
    }
  }
  // the fonts drawn in another face are named, never asked about (font-embedding.md, 10)
  const source = fontTarget(from)
  const replaced = source && (await fontsReplacedWarning(() => readInput(input), source, to))
  if (replaced) ctx.warn(replaced)
  // a .gladimage's folder form (docs/spec/gladimage.md, Folder form)
  if (bytes && to === 'gladimage' && form() === 'folder')
    result.detail = {
      ...result.detail,
      gladimage: await (await import('../formats/image-file')).writeGladImageFolder(written, bytes),
    }
  else if (bytes) await writeChecked(written, bytes)
  return { output: written, detail: result.detail }
}

/** the target that keeps a source's macros (docs/spec/conversions.md, 11) */
const KEEPS_MACROS: Readonly<Record<string, string>> = {
  docm: 'gladdoc or .dotm',
  dotm: 'gladdoc',
  xlsm: 'gladsheet',
  xltm: 'gladsheet',
  potm: 'pptm',
  ppsm: 'pptm',
  gladdoc: 'docm',
  gladsheet: 'xlsm',
}

/** the sources `convert` writes PDF from: `.docx and .xlsx` */
function pdfSources(): string {
  const from = Object.entries(allRoutes())
    .filter(([, tos]) => tos.includes('pdf'))
    .map(([source]) => `.${source}`)
  return from.length > 1 ? `${from.slice(0, -1).join(', ')} and ${from.at(-1)}` : from.join('')
}

/** What to do instead of a route `convert` does not make: another command when one makes it. */
function refusalSuggestion(from: string, to: string, input: string): string {
  if ((from === 'html' || from === 'htm') && to === 'docx')
    return `make the Word document with \`gladoffice create --type docx --from ${basename(input)} --out <file.docx>\` (it reads the HTML semantically; a layout conversion needs the GladOffice app)`
  // a dedicated command that makes it (exports/dedicated.ts)
  const dedicated = dedicatedFor(from, to)[0]
  if (dedicated)
    return `make it with \`gladoffice ${dedicated.command} ${basename(input)} ${dedicated.folder ? '--out <folder>' : `--format ${to} --out <file>`}\`, or \`gladoffice export ${basename(input)} --to ${to}\``
  if (to === 'pdf') return 'export to PDF from the GladOffice app (https://gladoffice.com)'
  if (from === 'svg')
    return 'an SVG is edited in place (`gladoffice svg read`, `gladoffice svg apply`); it exports to the targets in detail.supported'
  return 'pick a target from detail.supported; `gladoffice guide export` lists every route'
}

/**
 * A docx as a `.gladdoc` (docs/spec/gladdoc.md, CLI and MCP); a `.gladdoc` already at the
 * output (with --force) gives its ids to the blocks that survive.
 */
async function toGladdoc(
  input: string,
  output: string,
  form: 'zip' | 'folder',
  /** --embed-fonts: the docx with its fonts embedded, before it is packed */
  embed: (docx: Uint8Array) => Promise<{ bytes: Uint8Array; embedded: string[] }> | undefined,
): Promise<Produced> {
  const previous = await previousGladdoc(output)
  const source = await documentOf(input)
  const fonts = await embed(source)
  const docx = fonts?.bytes ?? source
  return {
    detail: {
      gladdoc: await writeGladdoc(output, docx, { form, previous }),
      ...(fonts ? { fonts: { embedded: fonts.embedded } } : {}),
    },
  }
}

/**
 * A `.gladdoc` (ZIP or folder) is decoded to its docx: that is the .docx target, and the
 * other targets are the docx's, made from a temporary copy named like the input.
 */
async function fromGladdoc(
  input: string,
  to: string,
  output: string,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<Produced> {
  // the package as it was: a .docm's when it holds macros (docs/spec/gladdoc.md, Macros)
  const docx = gladdocDocx((await readGladdoc(input))!, input)
  const { dropMacros, hasMacros } = await import('@gladoffice/ooxml-repair')
  const macros = hasMacros(docx)
  if (to === 'docm') {
    if (!macros)
      throw new CliError(EXIT.usage, `${basename(input)} holds no macros`, undefined, {
        reason: 'unsupported',
        suggestion: 'convert it to .docx',
      })
    return { bytes: docx, detail: {} }
  }
  const bytes = macros ? await dropMacros(docx, { asDocument: true }) : docx
  return macroFree(input, 'docx', bytes, macros, to, (copy) =>
    produce(copy, 'docx', to, output, args, ctx),
  )
}

/**
 * A macro-enabled file or a template (docs/spec/conversions.md, 11) as its family's file: that
 * file is the package without its macros, a template as the document it makes, and the other
 * targets are its own, made from a temporary copy.
 */
async function fromMacroFile(
  input: string,
  plain: 'docx' | 'xlsx' | 'pptx',
  to: string,
  output: string,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<Produced> {
  const { documentAsTemplate, dropMacros, hasMacros, templateAsDocument } =
    await import('@gladoffice/ooxml-repair')
  const bytes = readInput(input)
  // the family's other macro-enabled type keeps the macros
  if (to === 'dotm') return { bytes: await documentAsTemplate(bytes), detail: {} }
  if (to === 'pptm') return { bytes: await templateAsDocument(bytes), detail: {} }
  // the plain content type also for a macro-enabled file without a VBA project
  const document = await dropMacros(bytes, { asDocument: true })
  return macroFree(input, plain, document, hasMacros(bytes), to, (copy) =>
    produce(copy, plain, to, output, args, ctx),
  )
}

/**
 * `bytes`, a package without macros in the `plain` format: the `plain` target itself, else
 * what `make` writes from a temporary copy named like the input; `macros_removed` when the
 * source held macros.
 */
async function macroFree(
  input: string,
  plain: string,
  bytes: Uint8Array,
  removed: boolean,
  to: string,
  make: (copy: string) => Promise<Produced>,
): Promise<Produced> {
  const said = removed ? { macros_removed: true } : {}
  if (to === plain) return { bytes, detail: said }
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-convert-'))
  try {
    const copy = join(dir, `${basename(input, extname(input))}.${plain}`)
    writeCopy(copy, bytes)
    const made = await make(copy)
    return { ...made, detail: { ...made.detail, ...said } }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * An xlsx as a `.gladsheet` (docs/spec/gladsheet.md, CLI and MCP); a `.gladsheet` already at
 * the output (with --force) gives its ids to the sheets and rows that survive.
 */
async function toGladsheet(
  input: string,
  output: string,
  form: 'zip' | 'folder',
): Promise<Produced> {
  const { previousGladsheet, writeGladsheet } = await import('../formats/gladsheet')
  const previous = await previousGladsheet(output)
  return {
    detail: {
      gladsheet: await writeGladsheet(output, await documentOf(input), { form, previous }),
    },
  }
}

/**
 * The input's package; a template's as the document Office makes from it, its macros kept
 * (docs/spec/conversions.md, 11), so a .gladdoc or .gladsheet never holds a template
 */
async function documentOf(input: string): Promise<Uint8Array> {
  const bytes = readInput(input)
  if (!/^(dot|xlt)[xm]$/.test(extension(input))) return bytes
  return (await import('@gladoffice/ooxml-repair')).templateAsDocument(bytes)
}

/**
 * A `.gladsheet` (ZIP or folder) is decoded to its xlsx, with the formulas' results computed
 * by the engine as `sheet apply` writes them: that is the .xlsx target, and the other targets
 * are the xlsx's, made from a temporary copy named like the input.
 */
async function fromGladsheet(
  input: string,
  to: string,
  output: string,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<Produced> {
  const { withSheetFile, writeComputed, readGladsheet, gladsheetXlsx } =
    await import('../formats/gladsheet')
  let xlsx = gladsheetXlsx((await readGladsheet(input))!, input)
  const { hasMacros } = await import('@gladoffice/ooxml-repair/has-macros')
  const macros = hasMacros(xlsx)
  if (to === 'xlsx' || to === 'xlsm') {
    // an .xlsx never holds a VBA project; an .xlsm is only a workbook with macros
    // (docs/spec/gladsheet.md, Macros)
    if (to === 'xlsm' && !macros)
      throw new CliError(EXIT.usage, `${basename(input)} holds no macros`, undefined, {
        reason: 'unsupported',
        suggestion: 'convert it to .xlsx',
      })
    if (to === 'xlsx' && macros)
      xlsx = await (await import('@gladoffice/ooxml-repair')).dropMacros(xlsx, { asDocument: true })
    // the cache sidecar's values may predate the cells: the xlsx keeps none (spreadsheet.md,
    // Conversions)
    const w = await writeComputed(xlsx, output, { converted: true, fill: true })
    for (const note of w.notes ?? []) ctx.warn(note)
    return {
      detail: {
        cached_values: w.cachedValues,
        ...w.counts,
        ...(to === 'xlsx' && macros ? { macros_removed: true } : {}),
        ...(w.warning ? { warning: w.warning } : {}),
      },
    }
  }
  const made = await withSheetFile(input, (copy) => produce(copy, 'xlsx', to, output, args, ctx), {
    computed: true,
  })
  // the other targets hold no macros either (docs/spec/conversions.md, 11)
  return macros ? { ...made, detail: { ...made.detail, macros_removed: true } } : made
}

async function produce(
  input: string,
  from: string,
  to: string,
  output: string,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<Produced> {
  if (from === 'gladdoc') return fromGladdoc(input, to, output, args, ctx)
  if (from === 'gladsheet') return fromGladsheet(input, to, output, args, ctx)
  // a headless export of finished work (exports/routes.ts) comes before the in-process routes
  const area = exportArea(from, to)
  if (area) return (await area.load()).produce({ input, from, to, output, args, ctx })
  const password = flagString(args, 'password')
  if (from === 'gladmusic' || to === 'gladmusic') return convertMusic(input, from, to, ctx)
  if (isViewerRoute(from, to)) return convertViewer(input, from, to, ctx)
  if (to === 'svg' && (from === 'pdf' || from === 'ai')) {
    const { vectorToSvg } = await import('../formats/pdf-vector')
    return vectorToSvg(input, { pages: flagString(args, 'pages'), password, warn: ctx.warn })
  }
  if (from === 'pdf') {
    try {
      const read = readInput(input)
      // Excel keeps its conversion as the app's does (pdf-office-ocr.md)
      const bytes = to === 'xlsx' ? read : await ocrForConversion(read, password, args, ctx)
      const r = await convertPdf(bytes, to as PdfTarget, {
        password,
        onProgress: (page, total) => ctx.log(`page ${page}/${total}`),
      })
      for (const warning of await pdfLossWarnings(bytes, to, password, r.warnings))
        ctx.warn(warning)
      return { bytes: r.bytes, detail: { pages: r.pages, warnings: r.warnings } }
    } catch (err) {
      if (err instanceof PdfLoadError && err.code === 'password-required')
        throw pdfLoadCliError(err, password)
      if (err instanceof PdfLoadError)
        throw new CliError(
          EXIT.conversion,
          err.message,
          { pdf_error: err.code },
          { reason: err.code === 'corrupt' ? 'invalid_file' : 'conversion_failed' },
        )
      throw err
    }
  }
  if (to === 'glad' && ['csv', 'xlsx', 'xlsm'].includes(from)) {
    const { tableDesign } = await import('../formats/table-deck')
    return tableDesign(input, from === 'csv', args, ctx)
  }
  if (to === 'glad' || to === 'site' || to === 'video') {
    const { outlineDesign } = await import('../formats/outline')
    const markdown =
      from === 'docx' ? (await wordMarkdown(input, ctx)).markdown : readDataText(input)
    const made = await outlineDesign(markdown, basename(input, extname(input)), to, args, ctx)
    return to === 'glad' ? made : { ...made, output: dialogName({ to, output, args, ctx }, 'glad') }
  }
  if (from === 'md' || from === 'markdown') {
    const text = readDataText(input)
    const title = basename(input, extname(input))
    if (to === 'html') {
      const html = await renderMathInHtml(await markdownToHtml(text, title))
      return { bytes: Buffer.from(html, 'utf-8'), detail: { title } }
    }
    return {
      bytes: await markdownToDocx(text, { file: input, ctx }, ctx.warn),
      detail: { title },
    }
  }
  if (from === 'csv' || to === 'csv' || to === 'tsv' || to === 'json') {
    return inRegion(regionFlag(args), async () => {
      if (from === 'csv') {
        const sheet = sheetNameFromStem(basename(input, extname(input)))
        const bytes = await csvToXlsx(readInput(input), sheet, ctx.warn, csvChoiceFlags(args))
        return { bytes, detail: { sheet } }
      }
      const { text, warnings, ...detail } = await sheetToCsv(input, {
        sheet: flagString(args, 'sheet'),
        format: to as 'csv' | 'tsv' | 'json',
        formatted: flagBool(args, 'formatted'),
      })
      for (const warning of warnings ?? []) ctx.warn(warning)
      // UTF-8 BOM, as the app writes CSV and TSV, so Excel opens the file without a wizard;
      // JSON has none (conversions.md, 6)
      return { bytes: Buffer.from((to === 'json' ? '' : '\ufeff') + text, 'utf-8'), detail }
    })
  }
  if (from === 'xlsx' && to === 'html') {
    return inRegion(regionFlag(args), async () => {
      const { workbookToHtml } = await import('../formats/xlsx-html')
      const title = basename(input, extname(input))
      const { html, sheets, warnings } = await workbookToHtml(input, title)
      for (const warning of warnings) ctx.warn(warning)
      return { bytes: Buffer.from(html, 'utf-8'), detail: { title, sheets } }
    })
  }
  if (to === 'dotx') {
    const { documentAsTemplate } = await import('@gladoffice/ooxml-repair')
    return { bytes: await documentAsTemplate(readInput(input)), detail: {} }
  }
  if (from === 'docx' && to === 'html') {
    const doc = await openDocument(readInput(input), 'read')
    try {
      const exported = documentHtml(doc, ctx.warn, { images: true })
      const title = basename(input, extname(input))
      const { stripPicturesIn } = await import('@gladoffice/ooxml-repair/picture')
      const pictures = stripPicturesIn(exported.html)
      const body = await renderMathInHtml(notesInHtml(pictures, exported.notes))
      const lang = textLanguage(exportedText(doc.editor.state.doc))
      const html =
        `<!doctype html>\n<html${lang && ` lang="${lang}"`}><head><meta charset="utf-8">` +
        `<title>${escapeMarkup(title)}</title></head>\n<body>\n${body}\n</body></html>\n`
      if (exported.skipped.images > 0) {
        ctx.warn({
          code: 'pictures_dropped',
          message: `${exported.skipped.images} linked or unsupported image(s) are not exported to HTML and were dropped`,
        })
      }
      return {
        bytes: Buffer.from(html, 'utf-8'),
        detail: {
          blocks: doc.editor.state.doc.childCount,
          skipped: exported.skipped,
          notes: exported.notes.length,
        },
      }
    } finally {
      closeDocument(doc)
    }
  }
  if (from === 'docx' && to === 'txt') {
    const doc = await openDocument(readInput(input), 'read')
    try {
      const { documentPlainText } = await import('@gladoffice/docs-core/plain-text')
      const { text, formatted, hidden } = documentPlainText(doc.editor.getJSON(), {
        footnote: doc.side.footnotes,
        endnote: doc.side.endnotes,
      })
      if (hidden) warnHiddenText(ctx.warn)
      if (formatted)
        ctx.warn({
          code: 'formatting_dropped',
          message: 'plain text keeps the words only: formatting, pictures and tables are dropped',
        })
      return {
        bytes: Buffer.from(text, 'utf-8'),
        detail: { blocks: doc.editor.state.doc.childCount },
      }
    } finally {
      closeDocument(doc)
    }
  }
  if (to === 'md') {
    const { markdown, detail } = await wordMarkdown(input, ctx)
    return { bytes: Buffer.from(markdown, 'utf-8'), detail }
  }
  const r = await convertLegacyWorkbook(input, output)
  const source = readInput(input)
  const lost = legacySheetLoss(source)
  if (lost.length)
    ctx.warn({ code: 'legacy_sheet_loss', message: `The XLSX copy omits: ${lost.join(', ')}.` })
  const macros = hasLegacyMacros(source)
  return { detail: { ...r, ...(macros ? { macros_removed: true } : {}) } }
}

/** A Word document's Markdown; what it has no form for is warned about. */
async function wordMarkdown(
  input: string,
  ctx: CommandContext,
): Promise<{ markdown: string; detail: Record<string, unknown> }> {
  const doc = await openDocument(readInput(input), 'read')
  try {
    const exported = documentHtml(doc, ctx.warn)
    // Markdown counts on by itself: another number starts a list of its own
    const html = exported.html.replace(/<\/li><li value="(\d+)"/g, '</li></ol><ol start="$1"><li')
    const markdown = notesMarkdown(await htmlToMarkdown(html), exported.notes)
    // a note's mark has an id
    if (/<su[bp]>/.test(exported.html))
      ctx.warn({
        code: 'raised_text_flattened',
        message: 'superscript and subscript have no Markdown form: 10² reads 102 there',
        suggestion: 'convert to HTML when they matter',
      })
    if (exported.skipped.images > 0) {
      ctx.warn({
        code: 'pictures_dropped',
        message: `${exported.skipped.images} image(s) have no Markdown form and were dropped`,
        suggestion: 'use `gladoffice docs read --html` when the images matter',
      })
    }
    return {
      markdown: markdown.trimEnd() + '\n',
      detail: {
        blocks: doc.editor.state.doc.childCount,
        skipped: exported.skipped,
        formulas_as_text: exported.formulasAsText,
        notes: exported.notes.length,
      },
    }
  } finally {
    closeDocument(doc)
  }
}

/** MusicXML and MIDI both ways; what the conversion dropped or approximated is detail.report. */
async function convertMusic(
  input: string,
  from: string,
  to: string,
  ctx: CommandContext,
): Promise<Produced> {
  const bytes = readInput(input)
  let out: Uint8Array
  let report: InterchangeNote[]
  const extra: Record<string, unknown> = {}
  try {
    if (from === 'gladmusic') {
      const doc = parseMusic(bytes, input)
      if (to === 'musicxml' || to === 'abc') {
        const r = to === 'abc' ? exportAbc(doc) : exportMusicXml(doc)
        out = Buffer.from(r.text, 'utf-8')
        report = r.report
      } else {
        const r = exportMidi(doc)
        out = r.bytes
        report = r.report
      }
    } else {
      const title = basename(input, extname(input))
      const r =
        from === 'mid' || from === 'midi'
          ? importMidi(bytes, { title })
          : from === 'abc'
            ? importAbc(bytes, { title })
            : await importMusicXml(bytes, { title })
      // read back before it is written: an import that would not open is a failed one
      out = serializeReadable(r.doc)
      report = r.report
      extra.tracks = r.doc.tracks.length
      extra.bars = r.doc.sections.reduce((n, s) => n + s.bars.length, 0)
    }
  } catch (err) {
    if (err instanceof CliError) throw err
    throw new CliError(
      EXIT.conversion,
      `cannot convert ${basename(input)}: ${err instanceof Error ? err.message : String(err)}`,
      undefined,
      { reason: 'conversion_failed' },
    )
  }
  if (report.length)
    ctx.warn({
      code: 'music_deviations',
      message: `${report.length} thing(s) were dropped or approximated (detail.report)`,
    })
  return {
    bytes: out,
    detail: { ...extra, report: report.slice(0, 200), deviations: report.length },
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const CONVERT_WARNING_CODES = [
  'charts_as_text',
  'legacy_sheet_loss',
  'formatting_dropped',
  'macros_removed',
  'music_deviations',
  'password_removed',
  'pictures_dropped',
  'raised_text_flattened',
] as const
