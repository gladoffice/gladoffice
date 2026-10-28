// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { basename, dirname, extname, join } from 'node:path'
import { PdfLoadError } from '@gladoffice/pdf2docx'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { csvToXlsx, sheetNameFromStem } from '../formats/csv'
import { convertPdf, type PdfTarget } from '../formats/pdf'
import { convertLegacyWorkbook, sheetToCsv } from '../formats/xlsx'
import {
  htmlToMarkdown,
  markdownToDocx,
  markdownToHtml,
  renderMathInHtml,
} from '../formats/markdown'
import {
  closeDocument,
  documentHtml,
  notesHtml,
  notesMarkdown,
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
  serialize,
  type InterchangeNote,
} from '../../../music-core/src/index'
import { extension, readInput, resolveInput, resolveOutput, writeOutput } from '../fs'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT } from '../result'

/**
 * Conversions that run in this process. Targets that need a page layout
 * engine (anything to PDF, HTML to Word) are not available outside the app;
 * they answer `unsupported`. Diagrams in Markdown are drawn in a local browser
 * when there is one (formats/diagrams.ts).
 */
const ROUTES: Record<string, readonly string[]> = {
  pdf: ['docx', 'pptx', 'xlsx'],
  csv: ['xlsx'],
  xls: ['xlsx'],
  xlsb: ['xlsx'],
  ods: ['xlsx'],
  md: ['docx', 'html'],
  markdown: ['docx', 'html'],
  docx: ['md', 'html'],
  xlsx: ['csv'],
  xlsm: ['csv'],
  // music (docs/spec/music.md, Command line and MCP)
  gladmusic: ['musicxml', 'mid', 'abc'],
  abc: ['gladmusic'],
  musicxml: ['gladmusic'],
  mxl: ['gladmusic'],
  xml: ['gladmusic'],
  mid: ['gladmusic'],
  midi: ['gladmusic'],
}

export const convertCommand: CommandDef = {
  name: 'convert',
  summary: 'Convert a document to another format using the GladOffice engines.',
  usage: 'convert <file> --to <format> [--out <path>] [--force] [--password <pw>] [--sheet <name>]',
  options: [
    { name: 'to', value: 'format', description: 'target format: ' + describeRoutes() },
    { name: 'out', value: 'path', description: 'output file (default: same name, new extension)' },
    { name: 'force', description: 'overwrite an existing output file' },
    { name: 'password', value: 'pw', description: 'password for an encrypted PDF' },
    {
      name: 'sheet',
      value: 'name',
      description: 'xlsx→csv: worksheet to export (default: the active one)',
    },
  ],
  async run(args, ctx) {
    const input = resolveInput(args.positionals[0], ctx)
    const from = extension(input)
    const to = flagString(args, 'to')?.toLowerCase()
    if (!to)
      throw new CliError(EXIT.usage, 'missing --to <format>', undefined, {
        reason: 'missing_argument',
      })
    const targets = ROUTES[from]
    if (!targets?.includes(to)) {
      throw new CliError(
        EXIT.usage,
        to === 'pdf'
          ? `cannot convert .${from} to .pdf: PDF output needs the GladOffice app's page layout, which the CLI does not have`
          : `cannot convert .${from} to .${to}`,
        { supported: describeRoutes() },
        {
          reason: 'unsupported',
          suggestion:
            to === 'pdf'
              ? 'export to PDF from the GladOffice app (https://gladoffice.com)'
              : 'pick a route from detail.supported',
        },
      )
    }
    // resolved before run(): the legacy-workbook route writes the output itself
    const output = resolveOutput(flagString(args, 'out'), ctx, {
      fallback: join(dirname(input), `${basename(input, extname(input))}.${to}`),
      force: flagBool(args, 'force'),
      fresh: true,
    })
    const result = await run(input, from, to, output, args, ctx)
    if (result.bytes) writeOutput(output, result.bytes)
    return {
      summary: `converted ${basename(input)} → ${basename(output)}`,
      outputPath: output,
      detail: result.detail,
    }
  },
}

interface Produced {
  bytes?: Uint8Array
  detail: Record<string, unknown>
}

async function run(
  input: string,
  from: string,
  to: string,
  output: string,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<Produced> {
  const password = flagString(args, 'password')
  if (from === 'gladmusic' || to === 'gladmusic') return convertMusic(input, from, to, ctx)
  if (from === 'pdf') {
    try {
      const r = await convertPdf(readInput(input), to as PdfTarget, {
        password,
        onProgress: (page, total) => ctx.log(`page ${page}/${total}`),
      })
      return { bytes: r.bytes, detail: { pages: r.pages, warnings: r.warnings } }
    } catch (err) {
      if (err instanceof PdfLoadError) {
        const code = err.code === 'password-required' ? EXIT.file : EXIT.conversion
        throw new CliError(code, err.message, { reason: err.code })
      }
      throw err
    }
  }
  if (from === 'md' || from === 'markdown') {
    const text = Buffer.from(readInput(input)).toString('utf-8')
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
  if (from === 'csv') {
    const sheet = sheetNameFromStem(basename(input, extname(input)))
    return { bytes: await csvToXlsx(readInput(input), sheet), detail: { sheet } }
  }
  if (to === 'csv') {
    const { csv, ...detail } = await sheetToCsv(input, { sheet: flagString(args, 'sheet') })
    // UTF-8 BOM, as the app writes it, so Excel opens the file without a wizard
    return { bytes: Buffer.from('\ufeff' + csv, 'utf-8'), detail }
  }
  if (from === 'docx' && to === 'html') {
    const doc = await openDocument(readInput(input))
    try {
      const exported = documentHtml(doc, { notes: 'html', images: true })
      const title = basename(input, extname(input))
      const body = await renderMathInHtml(exported.html + notesHtml(exported.notes))
      const html =
        '<!doctype html>\n<html><head><meta charset="utf-8">' +
        `<title>${escapeHtml(title)}</title></head>\n<body>\n${body}\n</body></html>\n`
      if (exported.skipped.images > 0) {
        ctx.warn({
          code: 'images_dropped',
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
  if (to === 'md') {
    const doc = await openDocument(readInput(input))
    try {
      const exported = documentHtml(doc, { notes: 'markers' })
      const markdown = notesMarkdown(await htmlToMarkdown(exported.html), exported.notes)
      if (exported.skipped.images > 0) {
        ctx.warn({
          code: 'images_dropped',
          message: `${exported.skipped.images} image(s) have no Markdown form and were dropped`,
          suggestion: 'use `gladoffice docs read --html` when the images matter',
        })
      }
      return {
        bytes: Buffer.from(markdown.replace(/\n{3,}/g, '\n\n').trimEnd() + '\n', 'utf-8'),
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
  const r = await convertLegacyWorkbook(input, output)
  return { detail: { sheets: r.sheets } }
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
      out = serialize(r.doc)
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

function describeRoutes(): string {
  return Object.entries(ROUTES)
    .map(([from, tos]) => `${from}→${tos.join('/')}`)
    .join(', ')
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  )
}
