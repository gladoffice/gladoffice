// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { basename, dirname, join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { flagBool, flagString } from '../args'
import { pictureBrowser, type PictureBrowser } from '../formats/image-browser'
import { nodeOcrAssets } from '../formats/ocr-node'
import { ocrWorkers } from './convert-pool'
import {
  configurePdfFonts,
  engineLoadError,
  loadPdfium,
  pdfLoadCliError,
  pdfText,
} from '../formats/pdf'
import { PDF_DEFAULT_PAGES, PDF_PAGE_PREVIEW_CHARS } from './pdf'
import {
  absolutePath,
  createsFile,
  extension,
  readInput,
  resolveInput,
  preflightWrite,
  resolveOutput,
  sameFile,
  writeChecked,
  writeOutput,
} from '../fs'
import { runApplyBatch } from '../batch'
import { opSuggestion, PAGE_IMAGE_SESSION } from '../op-errors'
import { orient } from '@gladoffice/image-editor/formats/orient'
import { jpegOrientation, stripJpegMetadata } from '@gladoffice/ooxml-repair/jpeg'
import { pngOrientation } from '@gladoffice/ooxml-repair/png'
import { aliasedDetail, canonicalOps, parseOpsArray, readOpsInput } from '../ops-input'
import { previewChars } from '../preview'
import { regionFlag } from '../region-flag'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  if (verb === 'read') return read(file, args, ctx)
  if (verb === 'apply') return apply(file, args, ctx)
  throw new CliError(
    EXIT.usage,
    'expected "pdf read|apply <file.pdf>"',
    { supported: ['read', 'apply'] },
    {
      reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
      suggestion: 'run `gladoffice help pdf`',
    },
  )
}

type Args = Parameters<CommandDef['run']>[0]

function pdfPath(file: string | undefined, ctx: CommandContext): string {
  const path = resolveInput(file, ctx)
  if (extension(path) !== 'pdf') {
    throw new CliError(EXIT.usage, `not a PDF: ${path}`, undefined, {
      reason: 'unsupported',
      suggestion:
        'read an Office file with `gladoffice docs read <file>`, `gladoffice sheet read <file>` or `gladoffice slides read <file>`',
    })
  }
  return path
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** the PDF assistant's ops that run only in the app, with the reason tests/headless-parity.json gives */
const APP_OPS = new Map([['pdf_image_cutout', PAGE_IMAGE_SESSION]])

async function read(
  file: string | undefined,
  args: Args,
  ctx: CommandContext,
): Promise<CommandResult> {
  const path = pdfPath(file, ctx)
  const page = flagString(args, 'page')
  const range = flagString(args, 'range')
  if (page !== undefined && range !== undefined) {
    throw new CliError(EXIT.usage, '--page and --range are exclusive', undefined, {
      reason: 'invalid_argument',
    })
  }
  const full = flagBool(args, 'full')
  const password = flagString(args, 'password')
  const sections = await readSections(flagString(args, 'with'))
  const find = flagString(args, 'find')
  const wantsTexts = flagBool(args, 'texts')
  let windowed = false
  const select = (count: number): [number, number] => {
    if (page !== undefined) return parseSpan(page, count, '--page must be a 1-based page number')
    if (range !== undefined) return parseSpan(range, count, '--range must look like 3 or 3-10')
    if (full || wantsTexts) return [1, count]
    windowed = count > PDF_DEFAULT_PAGES
    return [1, Math.min(PDF_DEFAULT_PAGES, count)]
  }
  const bytes = readInput(path)
  let doc
  try {
    doc = await pdfText(bytes, {
      password,
      maxChars: previewChars(args, PDF_PAGE_PREVIEW_CHARS),
      select,
    })
  } catch (err) {
    throw pdfLoadCliError(err, password)
  }
  await loadPdfium()
  const headless = await import('@gladoffice/pdf/headless')
  // the copy permission, decided as the editor decides it, gates every part that gives the
  // document's content: the text and field values are withheld, a content part refused
  const copy = await headless.pdfCopyAllowed(bytes, password)
  const guarded = sections.filter((s) => !headless.PDF_UNGUARDED_SECTIONS.includes(s))
  if (!copy && (guarded.length || find || wantsTexts))
    throw new CliError(
      EXIT.usage,
      `the PDF's permissions do not allow copying its content (${[...guarded, ...(find ? ['find'] : []), ...(wantsTexts ? ['texts'] : [])].join(', ')})`,
      undefined,
      { reason: 'unsupported', suggestion: 'pass the owner password with --password' },
    )
  if (wantsTexts) {
    const pages = doc.pages_read.map((p) => p.page)
    const detail = await headless.readPdfFileTexts(bytes, pages, password)
    const scans = detail.notRead.length
      ? `; ${plural(detail.notRead.length, 'page')} whose text cannot be read`
      : ''
    const kept = detail.kept
      ? `; ${plural(detail.kept.length, 'paragraph')} that cannot be translated`
      : ''
    return {
      summary: `${basename(path)}: ${plural(detail.texts.length, 'text')}${kept}${scans}`,
      detail,
    }
  }
  const { formPages, ...text } = doc
  const first = doc.pages_read[0]?.page
  const last = doc.pages_read.at(-1)?.page
  const detail: Record<string, unknown> = { ...text }
  if (!copy) {
    detail.pages_read = doc.pages_read.map((p) => ({
      ...p,
      text: '',
      truncated: false,
      empty_reason: 'withheld',
    }))
    detail.withheld =
      "the PDF's permissions do not allow copying its content: the text and form values are left out; pass the owner password with --password"
  }
  // the form fields with the PDF editor's engine, only when a read page has some
  if (formPages.length && copy)
    detail.fields = await headless.readPdfFields(bytes, formPages, password)
  // the Info with the editor's engine (docs/spec/pdf-agent.md, Info), fields with a value only
  const info = await headless.readPdfFileInfo(bytes, password)
  if (Object.keys(info).length) detail.info = info
  if (sections.length || find) {
    const pages = doc.pages_read.map((p) => p.page)
    Object.assign(
      detail,
      await headless.readPdfSections(bytes, { pages, sections, find, password }),
    )
  }
  if (first !== undefined && last !== undefined) detail.range = `${first}-${last}`
  if (windowed && last !== undefined) {
    const next = `${last + 1}-${Math.min(last + PDF_DEFAULT_PAGES, doc.pages)}`
    detail.truncated = `pages ${last + 1}-${doc.pages} not read; pass --range ${next} for the next ${PDF_DEFAULT_PAGES}, --page n for one, or --full for every page`
  }
  const read = detail.range ? `, read ${detail.range}` : ''
  const empty = (reason: string) => doc.pages_read.filter((p) => p.empty_reason === reason).length
  const forms = empty('form')
  const scans = empty('scan')
  const notes = [
    ...(detail.fields
      ? [`${plural((detail.fields as unknown[]).length, 'form field')} in detail.fields`]
      : []),
    ...(forms ? [`${plural(forms, 'form page')} without text (fill with pdf apply)`] : []),
    ...(scans ? [`${plural(scans, 'scanned page')} without a text layer`] : []),
    ...(copy ? [] : ['text withheld: copying is not allowed']),
  ]
  return {
    summary: `${basename(path)}: ${doc.pages} pages${read}${notes.length ? `; ${notes.join('; ')}` : ''}`,
    detail,
  }
}

/** The parts `--with` names, in their order; `all` is every part. */
async function readSections(value: string | undefined) {
  if (value === undefined) return []
  const { PDF_READ_SECTIONS } = await import('@gladoffice/pdf/headless')
  const ids = value.split(',').map((s) => s.trim())
  const unknown = ids.filter(
    (id) => id !== 'all' && !(PDF_READ_SECTIONS as readonly string[]).includes(id),
  )
  if (unknown.length)
    throw new CliError(
      EXIT.usage,
      `unknown --with part: ${unknown.join(', ')}`,
      { valid: [...PDF_READ_SECTIONS, 'all'] },
      { reason: 'invalid_argument', suggestion: `use ${PDF_READ_SECTIONS.join(', ')} or all` },
    )
  return PDF_READ_SECTIONS.filter((s) => ids.includes('all') || ids.includes(s))
}

/** Every op of the batch on one document, then the edited PDF and the parts written. */
async function apply(
  file: string | undefined,
  args: Args,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { text, source } = readOpsInput(args, ctx)
  const { ops, aliased } = await canonicalOps(parseOpsArray(text, source, ctx.warn), 'pdf')
  // a path that does not exist yet is a new PDF when the batch starts by adding pages
  // (docs/spec/pdf-agent.md, A new PDF; the headless FIRST_PAGE_OPS)
  const fresh = ['pdf_pages_insert_blank', 'pdf_pages_insert_file'].some((first) =>
    createsFile(file, ctx, ops, first),
  )
  const path = fresh ? newPdfPath(file!, ctx) : pdfPath(file, ctx)
  const password = flagString(args, 'password')
  const out = flagString(args, 'out')
  const force = flagBool(args, 'force')
  if (out !== undefined && extension(out) !== 'pdf')
    throw new CliError(EXIT.usage, '--out must end in .pdf', undefined, {
      reason: 'invalid_argument',
    })
  // the engine's PDFium is configured before the editor's code opens a document
  await loadPdfium()
  const { applyPdfOps } = await import('@gladoffice/pdf/headless')
  await configurePdfFonts(ctx)
  const bytes = fresh ? null : readInput(path)
  const pictures = pdfPictures(ctx)
  const author = flagString(args, 'author')
  const region = regionFlag(args)
  const env = {
    ...(password !== undefined ? { password } : {}),
    ...(author ? { author } : {}),
    ...(region ? { region } : {}),
    fileName: basename(out ?? path),
    readFile: (other: string) => {
      const abs = resolveInput(other, ctx)
      if (extension(abs) !== 'pdf') throw new Error('not a .pdf file')
      return readInput(abs)
    },
    readAttachment: (other: string) => readInput(resolveInput(other, ctx)),
    readPicture: pictures.read,
    encodeJpeg: pictures.encodeJpeg,
    ocrWorkers: ocrWorkers(),
    // language data that cannot be had rejects its pdf_ocr op with the CLI's own message and advice
    ocrAssets: (langs: string[]) =>
      nodeOcrAssets(langs, ctx).catch((err: unknown) => {
        if (err instanceof CliError) ocrMissing = err
        throw err
      }),
  }
  let ocrMissing: CliError | undefined
  let ocrAdvice: string | undefined
  // every attempt starts from the unchanged bytes (batch.ts, runApplyBatch)
  const {
    outcome: result,
    applied,
    done,
  } = await runApplyBatch(
    args,
    ops,
    async (some) => {
      const index = some.findIndex((op) => APP_OPS.has(String((op as { op?: unknown })?.op)))
      if (index >= 0) {
        const op = String((some[index] as { op: unknown }).op)
        return {
          failure: {
            index,
            op,
            code: 'unavailable',
            message: `${op}: ${APP_OPS.get(op)!}`,
            needs: 'app',
            run_in: 'live_tab_execute',
          },
        }
      }
      let r
      try {
        r = await applyPdfOps(bytes, some, env)
      } catch (err) {
        throw pdfLoadCliError(engineLoadError(err), password)
      }
      // a redaction does without the browser, so another op's failure is its own
      if (!r.ok && r.failure.error === pictures.missing?.message) throw pictures.missing
      if (!r.ok && ocrMissing) {
        ocrAdvice = ocrMissing.suggestion
        ocrMissing = undefined
        return { failure: { ...r.failure, reason: 'unavailable' } }
      }
      return r.ok ? { ok: r } : { failure: r.failure }
    },
    (f) =>
      (f.op === 'pdf_ocr' && f.code === 'unavailable' ? ocrAdvice : undefined) ??
      (f.code === 'unavailable'
        ? 'with the PDF open in a GladOffice tab, connect with live_connect and run the op there with live_tab_execute, or leave it out of the batch'
        : ops.length === 1 && f.code === 'unknown_op'
          ? 'No supported op with this name. See `guide pdf` for valid operations.'
          : opSuggestion(f, 'pdf')),
  ).finally(() => pictures.close())
  const dry = flagBool(args, 'dry-run')
  const target = out === undefined ? path : absolutePath(out, ctx)
  const stem = basename(target).replace(/\.pdf$/i, '')
  // a name given twice in one batch (two N-ups) numbers its later files: -nup, -nup-2; names
  // compare in lower case for a case-insensitive volume
  const used = new Set<string>()
  // the one PDF of a batch that changes nothing is the file --out names, unless that is the
  // input, which such a batch leaves alone (pdf-agent.md, Outputs): it goes beside it then
  // the same file by another spelling too: a link, or another case on a case-insensitive volume
  const input = absolutePath(path, ctx)
  const isInput = (file: string) => resolve(file) === input || sameFile(file, input)
  const exact =
    out !== undefined &&
    !isInput(target) &&
    !result.bytes &&
    result.outputs.length === 1 &&
    !result.outputs[0]!.ext
  const parts = result.outputs.map((o) => {
    const ext = o.ext ?? 'pdf'
    let suffix = o.suffix
    for (let n = 2; used.has(`${suffix}.${ext}`.toLowerCase()); n++) suffix = `${o.suffix}-${n}`
    used.add(`${suffix}.${ext}`.toLowerCase())
    return { ...o, suffix, path: exact ? target : join(dirname(target), `${stem}${suffix}.${ext}`) }
  })
  const over = parts.find((part) => isInput(part.path))
  if (over)
    throw new CliError(
      EXIT.file,
      `refusing to write over the file being read: ${over.path}`,
      undefined,
      {
        reason: 'output_exists',
        suggestion: 'choose another --out',
      },
    )
  const detail: Record<string, unknown> = {
    ops: ops.length,
    ...aliasedDetail(aliased),
    records: result.records,
    pages: result.pageCount,
    ...(parts.length ? { outputs: parts.map((p) => ({ path: p.path, pages: p.pages })) } : {}),
  }
  const warnings = result.warnings.length ? { warnings: result.warnings } : {}
  if (dry)
    return done({
      summary: `dry run: ${applied} op(s) validated, nothing written`,
      detail,
      ...warnings,
    })
  // every path is checked before anything is written
  const main = result.bytes
    ? resolveOutput(out, ctx, { fallback: path, force, fresh: out !== undefined })
    : undefined
  const written = parts.map((p) => resolveOutput(p.path, ctx, { force, fresh: true }))
  // written as they are: an attached .docx gets no Office repair
  for (const [i, part] of parts.entries()) {
    await preflightWrite(written[i]!)
    writeOutput(written[i]!, part.bytes)
  }
  if (main) await writeChecked(main, result.bytes!)
  const made = parts.length ? ` and ${plural(parts.length, 'file')} beside it` : ''
  const outputPath =
    main ??
    ((exact || parts[0]?.suffix === '-pages') && written.length === 1 ? written[0] : undefined)
  return done({
    summary: main
      ? `applied ${applied} op(s) to ${basename(main)} (${plural(result.pageCount, 'page')})${made}`
      : `${plural(parts.length, 'file')} written; ${basename(path)} unchanged`,
    ...(outputPath ? { outputPath } : {}),
    detail: { ...detail, hint: 'run `gladoffice pdf read` to confirm' },
    ...warnings,
  })
}

/** A new PDF's path: a .pdf the command may write. */
function newPdfPath(file: string, ctx: CommandContext): string {
  const path = absolutePath(file, ctx)
  if (extension(path) !== 'pdf')
    throw new CliError(EXIT.usage, `not a PDF: ${path}`, undefined, { reason: 'unsupported' })
  return path
}

/**
 * The pictures ops name by path (a signature, a background): PNG read here, JPEG and WebP
 * by the local browser's decoder (formats/image-browser.ts), which starts on the first one
 * and also writes the JPEGs of pdf_compress.
 */
function pdfPictures(ctx: CommandContext) {
  let browser: PictureBrowser | undefined
  // the engine turns a thrown error into op_rejected; a missing browser must stay `unavailable`
  const codec = <T>(work: (b: PictureBrowser) => Promise<T>) =>
    work((browser ??= pictureBrowser(ctx.env))).catch((err: unknown) => {
      if (err instanceof CliError && err.reason === 'unavailable') pictures.missing = err
      throw err
    })
  const pictures = {
    /** the local browser was missing: the batch's answer */
    missing: undefined as CliError | undefined,
    async read(other: string) {
      const abs = resolveInput(other, ctx)
      const kind = extension(abs)
      if (!['png', 'jpg', 'jpeg', 'webp'].includes(kind))
        throw new Error('not a png, jpg or webp picture')
      const bytes = readInput(abs)
      if (kind === 'png') {
        const png = PNG.sync.read(Buffer.from(bytes))
        const { data, width, height } = orient(
          { data: new Uint8ClampedArray(png.data), width: png.width, height: png.height },
          pngOrientation(bytes),
        )
        return { rgba: new Uint8Array(data.buffer), width, height }
      }
      const pixels = await codec((b) => b.decode(bytes, basename(abs)))
      // a JPEG goes into the PDF as it is, as the app embeds it; one its Exif turns is coded
      // again as it is seen, since PDF viewers ignore Exif
      const jpeg =
        kind === 'webp'
          ? undefined
          : jpegOrientation(bytes) === 1
            ? stripJpegMetadata(bytes)
            : await codec((b) => b.encode(pixels, 'image/jpeg', 95))
      return {
        rgba: new Uint8Array(pixels.data.buffer, pixels.data.byteOffset, pixels.data.length),
        width: pixels.width,
        height: pixels.height,
        ...(jpeg ? { jpeg } : {}),
      }
    },
    /** the JPEG encoder of pdf_compress and of redacted scans, as the app's canvas encodes */
    async encodeJpeg(rgba: Uint8Array, width: number, height: number, quality: number) {
      const data = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.length)
      return codec((b) => b.encode({ data, width, height }, 'image/jpeg', quality))
    },
    close: async () => browser?.close(),
  }
  return pictures
}

function parseSpan(spec: string, count: number, usage: string): [number, number] {
  const m = /^(\d+)(?:-(\d+))?$/.exec(spec)
  if (!m) throw new CliError(EXIT.usage, usage, undefined, { reason: 'invalid_argument' })
  const start = Number(m[1])
  const end = m[2] === undefined ? start : Number(m[2])
  if (start < 1 || start > end || end > count) {
    throw new CliError(
      EXIT.usage,
      `page span ${spec} out of bounds (1-${count})`,
      { valid_range: [1, count] },
      { reason: 'out_of_range', suggestion: `use pages between 1 and ${count}` },
    )
  }
  return [start, end]
}
