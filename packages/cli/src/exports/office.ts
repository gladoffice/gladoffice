// SPDX-License-Identifier: Apache-2.0
/**
 * The office area's headless exports (exports/types.ts; docs/spec/conversions.md, Word and
 * Excel to PDF): loaded on first use. A Word or Excel file opens in its own editor on a page
 * of a local Chrome, Chromium or Edge (office-page.mjs, src/office-page.ts) and that
 * editor's Export PDF writes the file, which comes back through the headless export's
 * chunks (formats/headless-export.ts). The page fetches only what this process answers:
 * the input, the editor's modules and files and the GladOffice fonts.
 */
import { basename, extname } from 'node:path'
import { zipSync } from 'fflate'
import { flagString } from '../args'
import { readInput, type PathContext } from '../fs'
import {
  DiagramBrowser,
  fileType,
  findBrowser,
  localFile,
  type PageFiles,
} from '../formats/diagrams'
import { woff2ToSfntWith } from '@gladoffice/fonts/woff2'
import type { PdfMarkup } from '@gladoffice/platform/export-settings'
import { loadFontkit } from '@gladoffice/pdf-text/faces'
import { loadPdfium } from '../formats/pdf'
import { runPageExport } from '../formats/headless-export'
import { bundledFontsDir, hostedFontsDir, officePageFiles } from '../resources'
import { CliError, EXIT, type Warning, unavailable, BROWSER_INSTALL_HINT } from '../result'
import { pictureTextNote } from '../text-in-picture'
import { markupFlag, OFFICE_PDF_EDITOR } from './office-routes'
import type { ExportCall, Produced } from './types'

/** the app's hidden editor size (shell.md, Office files to PDF) */
const VIEWPORT = { width: 1280, height: 900 }
/** where the page fetches the editor's modules and files (office-page.mjs) */
const OFFICE_ASSET = '/asset/'
/** how long the editor may take to open the file before its export starts */
const OPEN_WAIT_MS = 120_000

/**
 * The page's files by name, with each TrueType face the PDF writer asks for (`Carlito-Bold.ttf`)
 * unpacked from the WOFF2 that ships in its place (office-page.mjs), once per process.
 */
export async function officeAssets(
  file: (name: string) => Uint8Array | undefined,
): Promise<(name: string) => Uint8Array | undefined> {
  const fontkit = await loadFontkit()
  const unpacked = new Map<string, Uint8Array | undefined>()
  return (name) => {
    const found = file(name)
    if (found || !name.endsWith('.ttf')) return found
    if (!unpacked.has(name)) {
      const woff2 = file(name.replace(/\.ttf$/, '.woff2'))
      unpacked.set(name, woff2 && woff2ToSfntWith(fontkit, woff2))
    }
    return unpacked.get(name)
  }
}

let assets: Promise<(name: string) => Uint8Array | undefined> | undefined

export interface OfficePdf {
  bytes: Uint8Array
  /** the alerts the editor showed while opening or exporting */
  notes: string[]
  /** a document's texts that are in the page pictures only */
  pictureTexts?: string[]
  /** a workbook's: the sheets printed, in order */
  sheets?: string[]
}

/** The PDF the file's editor exports (Docs for .docx, Sheets for .xlsx). */
export async function officePdf(
  path: string,
  ctx: PathContext,
  opts: {
    onProgress?: (done: number, total: number) => void
    sheet?: string
    /** a .docx's comments and revisions (docs-pdf-export.md, Markup) */
    markup?: PdfMarkup
  } = {},
  find: () => string | null = () => findBrowser(ctx.env),
): Promise<OfficePdf> {
  const ext = extname(path).slice(1).toLowerCase()
  const kind = OFFICE_PDF_EDITOR[ext as keyof typeof OFFICE_PDF_EDITOR]
  if (!kind)
    throw new CliError(EXIT.usage, `cannot lay out .${ext} as pages`, undefined, {
      reason: 'unsupported',
    })
  const editor = `the GladOffice ${kind === 'docs' ? 'Docs' : 'Sheets'} editor`
  const executable = needBrowser(`a PDF of .${ext} is laid out by ${editor}`, find)
  // a workbook saved without formula values prints the engine's (xlsx-formulas.ts)
  const input =
    kind === 'sheets'
      ? await (await import('../formats/xlsx-formulas')).withEngineValues(path, readInput(path))
      : readInput(path)
  const sheets = kind === 'sheets' ? await printedSheets(path, opts.sheet) : undefined
  const { made, bytes } = await pagePdf<{
    bytes: number
    notes: string[]
    pictureTexts?: string[]
    parts?: number[]
    printed?: string[]
  }>(
    executable,
    kind,
    input,
    `gladofficeOfficePdf(${JSON.stringify({ name: basename(path), waitMs: OPEN_WAIT_MS, ...(sheets ? { sheets } : {}), ...(opts.markup ? { markup: opts.markup } : {}) })})`,
    editor,
    ctx,
    { ...(opts.onProgress ? { onProgress: opts.onProgress } : {}), stallMs: OPEN_WAIT_MS },
  )
  const { notes, pictureTexts = [] } = made
  if (!made.parts) return { bytes, notes, pictureTexts }
  const joined = made.parts.length === 1 ? bytes : await joinPdfs(bytes, made.parts)
  return { bytes: joined, notes, sheets: made.printed ?? [] }
}

/**
 * The sheets a workbook's PDF prints, in tab order: `sheet` alone, else every visible
 * worksheet, as Excel's Entire workbook (conversions.md, Word and Excel to PDF, Which
 * sheets); chart sheets are left out, as the CSV and HTML exports leave them.
 */
export async function printedSheets(path: string, sheet: string | undefined): Promise<string[]> {
  const { withOpenWorkbook, pickSheet } = await import('../formats/xlsx')
  return withOpenWorkbook(path, async (_client, wb) =>
    sheet !== undefined
      ? [pickSheet(wb, sheet).name]
      : wb.sheets.filter((s) => s.hidden !== true && !s.chartSheet).map((s) => s.name),
  )
}

/**
 * The PDFs that follow each other in `bytes`, `parts` long, as one, with the first part's
 * document properties (conversions.md, Which sheets).
 */
export async function joinPdfs(bytes: Uint8Array, parts: readonly number[]): Promise<Uint8Array> {
  const { PDFDocument, PDFName } = await import('pdf-lib')
  const out = await PDFDocument.create({ updateMetadata: false })
  let at = 0
  for (const [index, length] of parts.entries()) {
    const part = await PDFDocument.load(bytes.subarray(at, at + length), { updateMetadata: false })
    at += length
    for (const page of await out.copyPages(part, part.getPageIndices())) out.addPage(page)
    if (index > 0) continue
    const text = (value: string | undefined, set: (value: string) => void) =>
      value !== undefined && set(value)
    text(part.getTitle(), (v) => out.setTitle(v))
    text(part.getAuthor(), (v) => out.setAuthor(v))
    text(part.getSubject(), (v) => out.setSubject(v))
    text(part.getKeywords(), (v) => out.setKeywords([v]))
    text(part.getCreator(), (v) => out.setCreator(v))
    text(part.getProducer(), (v) => out.setProducer(v))
    const created = part.getCreationDate()
    if (created) out.setCreationDate(created)
    const modified = part.getModificationDate()
    if (modified) out.setModificationDate(modified)
    const lang = part.catalog.lookup(PDFName.of('Lang'))
    if (lang) out.catalog.set(PDFName.of('Lang'), lang)
  }
  return out.save()
}

/** a local Chrome, Chromium or Edge for `what`, else `unavailable` */
export function needBrowser(what: string, find: () => string | null): string {
  const executable = find()
  if (!executable)
    throw unavailable(`${what} in Chrome, Chromium or Edge, and none was found`, 'browser', {
      suggestion:
        'install Chrome or Chromium, or set CHROME_PATH to the browser; or export the PDF in the GladOffice app',
      install_hint: BROWSER_INSTALL_HINT,
    })
  return executable
}

/**
 * A PDF made on a page of the browser at `executable` by the page module
 * `office-page-<page>.js` (office-page.mjs) from `input`, which the page reads at /input:
 * `call` starts it on the page, `maker` names it in errors, `extra` answers more files.
 */
export async function pagePdf<T extends { bytes?: number }>(
  executable: string,
  page: string,
  input: Uint8Array,
  call: string,
  maker: string,
  ctx: PathContext,
  opts: {
    onProgress?: (done: number, total: number) => void
    stallMs?: number
    extra?: PageFiles
  } = {},
): Promise<{ made: T; bytes: Uint8Array }> {
  assets ??= officePageFiles().then((page) => officeAssets(page.file))
  assets.catch(() => (assets = undefined))
  const asset = await assets
  const fonts = hostedFontsDir(ctx.env)
  const files: PageFiles = (at) => {
    if (at === '/input') return { bytes: input, type: 'application/octet-stream' }
    const more = opts.extra?.(at)
    if (more) return more
    if (at.startsWith(OFFICE_ASSET)) {
      const name = at.slice(OFFICE_ASSET.length)
      const bytes = asset(name)
      return bytes ? { bytes, type: fileType(name) } : undefined
    }
    // the GladOffice fonts: /fonts/<family slug>/<file>, the editor's font site
    const font = /^\/fonts\/(([\w-]+)\/[\w.-]+)$/.exec(at)
    // without the hosted fonts, the script fallbacks the package carries itself
    return font
      ? (localFile(fonts, font[1]!) ?? localFile(bundledFontsDir(font[2]!), font[1]!))
      : undefined
  }
  const browser = await DiagramBrowser.launch(executable, async () => '', {
    secure: true,
    files,
    viewport: VIEWPORT,
  }).catch((err: unknown) => {
    throw new CliError(
      EXIT.conversion,
      `the browser did not start (${err instanceof Error ? err.message : String(err)})`,
      undefined,
      { reason: 'conversion_failed' },
    )
  })
  try {
    // the editor's page module, with its chunks, from this process
    await browser
      .evaluate(
        `import(new URL(${JSON.stringify(`${OFFICE_ASSET}office-page-${page}.js`)}, location.href).href).then(() => 0)`,
      )
      .catch((err: unknown) => {
        throw new CliError(
          EXIT.conversion,
          `${maker} did not load (${err instanceof Error ? err.message : String(err)})`,
          undefined,
          { reason: 'conversion_failed' },
        )
      })
    const made = await runPageExport<T>(browser, call, opts)
    if (String.fromCharCode(...made.bytes.subarray(0, 5)) !== '%PDF-')
      throw new CliError(EXIT.conversion, `${maker} did not return a PDF`, undefined, {
        reason: 'conversion_failed',
      })
    return made
  } finally {
    await browser.close()
  }
}

/** Page count and the distinct page sizes in points, rounded, in page order. */
export async function pagesOf(bytes: Uint8Array) {
  const { PDFDocument } = await import('pdf-lib')
  const pages = (await PDFDocument.load(bytes)).getPages()
  const sizes: { width: number; height: number }[] = []
  for (const p of pages) {
    const size = { width: Math.round(p.getWidth()), height: Math.round(p.getHeight()) }
    if (!sizes.some((s) => s.width === size.width && s.height === size.height)) sizes.push(size)
  }
  return { pages: pages.length, pageSizes: sizes }
}

/** The editor's alerts as warnings: never dropped (no silent failure). */
export function noteWarnings(notes: string[]): Warning[] {
  return notes.map((message) => ({
    code: 'editor_notice',
    message,
    suggestion: 'check the PDF; the editor said this while opening or exporting the file',
  }))
}

/** Docs' Export Pages as Images: its resolution and file names (file-export-more.ts) */
export async function pageImages(input: string, pdf: Uint8Array): Promise<Produced> {
  const dpi = 192
  const pngs: Uint8Array[] = []
  await loadPdfium()
  const { encodeRgbaAsPng, pdfPagePixels } = await import('@gladoffice/pdf/headless')
  const pages = await pdfPagePixels(pdf, dpi, async (page) => {
    pngs.push(await encodeRgbaAsPng(page))
  })
  const stem = basename(input, extname(input))
  const name = (i: number) => `${stem}-${String(i + 1).padStart(pages >= 100 ? 3 : 2, '0')}.png`
  return {
    bytes: zipSync(Object.fromEntries(pngs.map((png, i) => [name(i), png])), { level: 0 }),
    detail: { format: 'zip', pages, dpi, via: 'browser' },
  }
}

export async function produce(call: ExportCall): Promise<Produced> {
  const sheet = call.from === 'xlsx' ? flagString(call.args, 'sheet') : undefined
  const made = await officePdf(call.input, call.ctx, {
    onProgress: (done, total) => call.ctx.log(`page ${done}/${total}`),
    ...markupFlag(call.args, call.from),
    ...(sheet === undefined ? {} : { sheet }),
  })
  for (const warning of noteWarnings(made.notes)) call.ctx.warn(warning)
  if (call.to === 'zip') return pageImages(call.input, made.bytes)
  const inPicture = pictureTextNote(made.pictureTexts ?? [])
  if (inPicture) call.ctx.warn({ code: 'text_in_picture', message: inPicture })
  return {
    bytes: made.bytes,
    detail: {
      ...(await pagesOf(made.bytes)),
      ...(made.sheets ? { sheets: made.sheets } : {}),
      via: 'browser',
    },
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const OFFICE_EXPORT_WARNING_CODES = ['editor_notice', 'text_in_picture'] as const
