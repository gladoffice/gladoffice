// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { statSync } from 'node:fs'
import { parseDocx } from '@gladoffice/docx-engine'
import { refreshDataBindings } from '@gladoffice/docs-core/docx-data-binding'
import { openPptx } from '@gladoffice/pptx-engine'
import { flagString } from '../args'
import { csvInfo } from '../formats/csv'
import { withOfficePassword } from '../formats/docx-password'
import { pdfInfo } from '../formats/pdf'
import { workbookSummary } from '../formats/xlsx'
import { extension, readInput, resolveInput } from '../fs'
import { FAMILY, assertPackageWithinLimits } from '../limits'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT } from '../result'
import { packageForm, sniffFormat } from '../sniff'

const EMU_PER_INCH = 914400

export const run: CommandDef['run'] = async (args, ctx) => {
  const path = resolveInput(args.positionals[0], ctx, 'any', flagString(args, 'password'))
  const named = extension(path)
  // a .gladdoc (file or folder) is one by its mimetype, under any name
  if (packageForm(path, 'gladdoc')) return describeGladdoc(path, named)
  // a file whose bytes say another kind (a .docx saved as .txt) is described as what it is
  const sniffed =
    FAMILY[named] || named === 'pdf' || named === 'glad' ? undefined : sniffFormat(path)
  const ext = sniffed ?? named
  // the package limits of the kind it is, which its extension did not apply
  if (sniffed && sniffed !== 'pdf' && sniffed !== 'glad') assertPackageWithinLimits(path, sniffed)
  const stat = statSync(path)
  const base = {
    path,
    format: ext,
    ...(sniffed ? { extension: named } : {}),
    size_bytes: stat.size,
    modified: stat.mtime.toISOString(),
  }
  const detail = await describe(path, ext, flagString(args, 'password'), ctx)
  const kind = sniffed ? `${ext} (named .${named})` : ext
  return { summary: `${kind} · ${detail.headline}`, detail: { ...base, ...detail.fields } }
}

interface Description {
  headline: string
  fields: Record<string, unknown>
}

async function describe(
  path: string,
  ext: string,
  password: string | undefined,
  ctx: Pick<CommandContext, 'warn'>,
): Promise<Description> {
  switch (ext) {
    case 'docx':
      return withOfficePassword(path, password, () => describeDocx(path))
    case 'pptx':
      return describePptx(path)
    case 'xlsx':
    case 'xlsm':
    case 'xls':
    case 'xlsb':
    case 'ods':
      return describeWorkbook(path)
    case 'pdf':
      return describePdf(path, password)
    case 'csv':
      return describeCsv(path)
    case 'md':
    case 'markdown':
    case 'html':
    case 'htm':
    case 'txt':
      return describeText(path, ext)
    case 'gladmusic':
      return describeMusic(path)
    case 'glad':
      return describeGlad(path, ctx)
    case 'svg':
      return describeSvg(path)
    case 'wav':
    case 'flac':
    case 'mp3':
    case 'm4a':
    case 'aac':
    case 'ogg':
    case 'opus':
      return describeSound(path, ext)
    default:
      throw new CliError(EXIT.usage, `unsupported file type: .${ext}`, undefined, {
        reason: 'unsupported',
      })
  }
}

/**
 * A `.gladdoc` file or folder (docs/spec/gladdoc.md, CLI and MCP): its form, entries, block
 * ids, media and whether it verifies; the body's blocks as for a docx once it does.
 */
async function describeGladdoc(path: string, named: string) {
  const { checkGladdoc, hasNewerMinor } = await import('@gladoffice/gladdoc')
  const { gladdocDocx, readGladdoc } = await import('../formats/gladdoc')
  const source = (await readGladdoc(path))!
  const { files, form } = source
  const issues = checkGladdoc(files)
  const errors = issues.filter((i) => i.severity === 'error').length
  // a file of a newer minor opens read-only: the CLI never writes over it (docs/format/README.md)
  const readOnly = hasNewerMinor(files)
  let blockIds = 0
  let media = 0
  let mediaBytes = 0
  let name: string | undefined
  for (const [entry, bytes] of files) {
    if (entry.endsWith('.gdt'))
      blockIds +=
        Buffer.from(bytes)
          .toString('utf-8')
          .match(/^ *[0-9a-f]{8} /gm)?.length ?? 0
    else if (entry.startsWith('media/')) {
      media++
      mediaBytes += bytes.length
    }
  }
  try {
    name = JSON.parse(Buffer.from(files.get('document.json') ?? []).toString('utf-8')).name
  } catch {
    // document.json is unreadable: the check counts it as an error
  }
  const docx = errors ? undefined : await describeDocx(gladdocDocx(source, path))
  const headline = errors
    ? `does not verify: ${errors} error(s); gladoffice gladdoc check names them`
    : `${docx!.headline}, ${media} media; verifies${readOnly ? '; made by a newer GladOffice, read-only' : ''}`
  const stat = statSync(path)
  const detail = {
    path,
    format: 'gladdoc',
    ...(named === 'gladdoc' ? {} : { extension: named }),
    // a folder's own size says nothing about its entries
    ...(form === 'zip' ? { size_bytes: stat.size } : {}),
    modified: stat.mtime.toISOString(),
    form,
    kind: 'document',
    ...(name ? { name } : {}),
    entries: files.size,
    ...(docx?.fields ?? {}),
    block_ids: blockIds,
    media,
    media_bytes: mediaBytes,
    verifies: !errors,
    ...(readOnly ? { read_only: true } : {}),
    errors,
    warnings: issues.length - errors,
  }
  return { summary: `gladdoc (${form}) · ${headline}`, detail }
}

async function describeDocx(path: string | Uint8Array): Promise<Description> {
  const parsed = await parseDocx(typeof path === 'string' ? readInput(path) : path, {
    documentPass: refreshDataBindings,
  })
  // hidden blocks (the trailing section properties) are not body blocks: the count
  // matches `docs read`
  const blocks = parsed.blocks.filter((b) => !b.hidden)
  const counts: Record<string, number> = {}
  // a chart is a passthrough block to the engine, but a chart to the reader (docs read's kind)
  for (const b of blocks) {
    const type = b.chartDisplay ? 'chart' : b.type
    counts[type] = (counts[type] ?? 0) + 1
  }
  const headings = blocks
    .filter((b) => b.type === 'heading')
    .slice(0, 20)
    .map((b) => ({
      level: b.level ?? 1,
      text: (b.runs ?? []).map((r) => r.text).join(''),
    }))
  return {
    headline: `${blocks.length} blocks, ${counts.heading ?? 0} headings, ${counts.table ?? 0} tables`,
    fields: {
      blocks: blocks.length,
      block_types: counts,
      headings,
      comments: parsed.comments.length,
      footnotes: parsed.footnotes.length,
      endnotes: parsed.endnotes.length,
      protected: parsed.protection !== null,
    },
  }
}

async function describePptx(path: string): Promise<Description> {
  const { deck } = await openPptx(readInput(path))
  const elements: Record<string, number> = {}
  for (const slide of deck.slides) {
    for (const el of slide.elements) elements[el.type] = (elements[el.type] ?? 0) + 1
  }
  return {
    headline: `${deck.slides.length} slides`,
    fields: {
      slides: deck.slides.length,
      slide_size_in: {
        width: round(deck.size.cx / EMU_PER_INCH),
        height: round(deck.size.cy / EMU_PER_INCH),
      },
      element_types: elements,
    },
  }
}

async function describeWorkbook(path: string): Promise<Description> {
  const wb = await workbookSummary(path)
  return {
    headline: `${wb.sheets.length} sheets`,
    fields: { sheets: wb.sheets, active_sheet: wb.activeSheet, defined_names: wb.definedNames },
  }
}

async function describePdf(path: string, password?: string): Promise<Description> {
  const info = await pdfInfo(readInput(path), password)
  return {
    headline: info.pages === null ? 'encrypted (password required)' : `${info.pages} pages`,
    fields: { ...info },
  }
}

function describeCsv(path: string): Description {
  const info = csvInfo(readInput(path))
  return {
    headline: `${info.rows} rows × ${info.columns} columns`,
    fields: { rows: info.rows, columns: info.columns, delimiter: info.delimiter },
  }
}

function describeText(path: string, ext: string): Description {
  const text = Buffer.from(readInput(path)).toString('utf-8')
  const lines = text.split(/\r?\n/)
  const fields: Record<string, unknown> = { lines: lines.length, characters: text.length }
  if (ext === 'md' || ext === 'markdown') {
    fields.headings = lines.filter((l) => /^#{1,6}\s/.test(l)).length
  }
  return { headline: `${lines.length} lines`, fields }
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}

async function describeMusic(path: string): Promise<Description> {
  const { musicSummary, parseMusic } = await import('../formats/music')
  const summary = musicSummary(parseMusic(readInput(path), path))
  return {
    headline: `"${summary.title}", ${summary.bpm} BPM, ${summary.key}, ${summary.meter}, ${summary.bars} bar(s), ${summary.tracks} track(s)`,
    fields: summary,
  }
}

/** a design; a newer minor and the values the reader reset are warnings (design.md, Forward safety) */
async function describeGlad(path: string, ctx: Pick<CommandContext, 'warn'>): Promise<Description> {
  const { newNotes, readDesignFile, readNoteWarnings } = await import('../formats/design')
  const notes = newNotes()
  const doc = await readDesignFile(path, path, notes)
  for (const warning of readNoteWarnings(path, notes)) ctx.warn(warning)
  return {
    headline: `${doc.kind ?? 'design'} "${doc.name}", ${doc.width}×${doc.height} px, ${doc.pages.length} page(s)`,
    fields: {
      kind: doc.kind ?? 'design',
      name: doc.name,
      width: doc.width,
      height: doc.height,
      pages: doc.pages.length,
    },
  }
}

/**
 * A sound file from its header (docs/spec/audio.md, CLI and MCP): WAV and FLAC with their
 * length, the others without decoding (that needs the browser: `audio read`).
 */
async function describeSound(path: string, ext: string): Promise<Description> {
  const bytes = readInput(path)
  const { sniffBits, sniffCodec, sniffRate } = await import('@gladoffice/audio-core')
  const next = 'gladoffice audio read for tracks, loudness and quiet stretches'
  if (ext === 'wav' || ext === 'flac') {
    const { openAudio } = await import('../formats/audio')
    const { doc, bits } = await openAudio(bytes, path)
    const seconds = Math.round((doc.length / doc.sampleRate) * 1000) / 1000
    return {
      headline: `sound, ${seconds} s, ${doc.sampleRate} Hz, ${doc.channelCount} channel(s), ${bits}-bit`,
      fields: { seconds, sample_rate: doc.sampleRate, channels: doc.channelCount, bits, next },
    }
  }
  const rate = sniffRate(bytes)
  // an AAC of 24 kHz or less, whose header cannot tell whether it plays at twice that
  const core = rate ? undefined : sniffRate(bytes, true)
  const codec = sniffCodec(bytes) ?? (core ? 'AAC' : undefined)
  const bits = sniffBits(bytes)
  return {
    headline: `sound${codec ? ` (${codec})` : ''}${rate ? `, ${rate} Hz` : core ? `, ${core} Hz (${core * 2} Hz if HE-AAC)` : ''}; its length and loudness: audio read`,
    fields: {
      ...(codec ? { codec } : {}),
      ...(rate ? { sample_rate: rate } : {}),
      ...(core ? { core_sample_rate: core } : {}),
      ...(bits ? { bits } : {}),
      next,
    },
  }
}

/** An `.svg` as the SVG editor opens it (docs/spec/svg-editor.md, AI: Outside agents). */
async function describeSvg(path: string): Promise<Description> {
  const { drawingSummary, openDrawing } = await import('../formats/svg')
  const drawing = await openDrawing(readInput(path), path)
  const s = drawingSummary(drawing.project)
  return {
    headline: `SVG drawing, ${s.width}×${s.height} px, ${s.layers} layer(s), ${s.bones} bone(s), ${s.tracks} track(s)`,
    fields: { ...s, editor_model: drawing.fromMetadata },
  }
}
