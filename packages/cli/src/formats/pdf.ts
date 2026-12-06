// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync } from 'node:fs'
import {
  convertPdfToDocx,
  convertPdfToPptx,
  convertPdfToXlsx,
  extract,
  PdfLoadError,
  type OcrEngine,
  type PdfiumModule,
} from '@gladoffice/pdf2docx'
import { clipText } from '../preview'
import { CliError, EXIT } from '../result'
import { ocrHelperPath, pdfiumWasmPath } from '../resources'
import { systemOcrEngine } from './ocr-system'

let pdfiumPromise: Promise<PdfiumModule> | null = null

/**
 * One PDFium for the command line: the PDF editor's engine module (`@gladoffice/pdf/pdfium`),
 * whose documents `pdf apply` opens, and its raw functions for pdf2docx. Same bootstrap as
 * the app (apps/shell/src/main/pdf2docx-local.ts): wasm bytes read by us, thisProgram pinned
 * so CJK argv cannot abort emscripten init.
 */
export function loadPdfium(): Promise<PdfiumModule> {
  pdfiumPromise ??= (async () => {
    const { configurePdfium, getPdfium } = await import('@gladoffice/pdf/pdfium')
    configurePdfium({ wasmBinary: readFileSync(pdfiumWasmPath()), thisProgram: 'gladoffice' })
    const wrapped = (await getPdfium()) as unknown as { pdfium: PdfiumModule }
    return wrapped.pdfium
  })()
  return pdfiumPromise
}

let ocrEngine: OcrEngine | null | undefined
function ocr(): OcrEngine | null {
  if (ocrEngine !== undefined) return ocrEngine
  const helper = ocrHelperPath()
  ocrEngine = helper ? systemOcrEngine(helper) : null
  return ocrEngine
}

interface PdfMetadata {
  title?: string
  author?: string
  subject?: string
  keywords?: string
  creator?: string
  producer?: string
}

const META_TAGS: [keyof PdfMetadata, string][] = [
  ['title', 'Title'],
  ['author', 'Author'],
  ['subject', 'Subject'],
  ['keywords', 'Keywords'],
  ['creator', 'Creator'],
  ['producer', 'Producer'],
]

function pdfMetadata(m: PdfiumModule, doc: number): PdfMetadata {
  const out: PdfMetadata = {}
  for (const [key, tag] of META_TAGS) {
    const value = extract.readMetaText(m, doc, tag)
    if (value) out[key] = value
  }
  return out
}

/** Opens without a password first, so `encrypted` reflects the document rather than the caller's flags. */
async function openPdf<T>(
  bytes: Uint8Array,
  password: string | undefined,
  fn: (m: PdfiumModule, doc: number, encrypted: boolean) => T,
): Promise<T> {
  const m = await loadPdfium()
  try {
    return extract.withPdfDocument(m, bytes, (doc) => fn(m, doc, false))
  } catch (err) {
    if (
      !(err instanceof PdfLoadError) ||
      err.code !== 'password-required' ||
      password === undefined
    )
      throw err
    return extract.withPdfDocument(m, bytes, (doc) => fn(m, doc, true), password)
  }
}

interface PdfInfo extends PdfMetadata {
  pages: number | null
  encrypted: boolean
}

export async function pdfInfo(bytes: Uint8Array, password?: string): Promise<PdfInfo> {
  try {
    return await openPdf(bytes, password, (m, doc, encrypted) => ({
      pages: m._FPDF_GetPageCount(doc),
      encrypted,
      ...pdfMetadata(m, doc),
    }))
  } catch (err) {
    if (err instanceof PdfLoadError && err.code === 'password-required' && password === undefined)
      return { pages: null, encrypted: true }
    throw err
  }
}

/** Why a page has no text: its content is form fields, only pictures (a scan), or nothing. */
type EmptyReason = 'form' | 'scan' | 'blank'

interface PdfPageText {
  page: number
  width_pt: number
  height_pt: number
  text: string
  truncated: boolean
  empty_reason?: EmptyReason
}

interface PdfText extends PdfMetadata {
  pages: number
  encrypted: boolean
  pages_read: PdfPageText[]
  /** read pages with form field widgets (their fields are read with the editor's engine) */
  formPages: number[]
}

interface PdfTextOptions {
  password?: string
  maxChars: number
  /** 1-based inclusive page span, chosen once the page count is known */
  select: (pageCount: number) => [number, number]
}

export async function pdfText(bytes: Uint8Array, opts: PdfTextOptions): Promise<PdfText> {
  return openPdf(bytes, opts.password, (m, doc, encrypted) => {
    const pages = m._FPDF_GetPageCount(doc)
    const [from, to] = opts.select(pages)
    const pages_read: PdfPageText[] = []
    const formPages: number[] = []
    for (let page = from; page <= to; page++) {
      const { widgets, ...read } = readPage(m, doc, page, opts.maxChars)
      if (widgets) formPages.push(page)
      pages_read.push(read)
    }
    return { pages, encrypted, ...pdfMetadata(m, doc), pages_read, formPages }
  })
}

const FPDF_PAGEOBJ_IMAGE = 3
const FPDF_ANNOT_WIDGET = 20

/** How many form field widgets and picture objects a page has. */
function pageContent(m: PdfiumModule, handle: number): { widgets: number; images: number } {
  let widgets = 0
  const annots = m._FPDFPage_GetAnnotCount?.(handle) ?? 0
  for (let i = 0; i < annots; i++) {
    const annot = m._FPDFPage_GetAnnot!(handle, i)
    if (!annot) continue
    if (m._FPDFAnnot_GetSubtype!(annot) === FPDF_ANNOT_WIDGET) widgets++
    m._FPDFPage_CloseAnnot!(annot)
  }
  let images = 0
  const objects = m._FPDFPage_CountObjects(handle)
  for (let i = 0; i < objects; i++)
    if (m._FPDFPageObj_GetType(m._FPDFPage_GetObject(handle, i)) === FPDF_PAGEOBJ_IMAGE) images++
  return { widgets, images }
}

function readPage(
  m: PdfiumModule,
  doc: number,
  page: number,
  maxChars: number,
): PdfPageText & { widgets: number } {
  const handle = m._FPDF_LoadPage(doc, page - 1)
  if (!handle) return { page, width_pt: 0, height_pt: 0, text: '', truncated: false, widgets: 0 }
  try {
    const width_pt = round(m._FPDF_GetPageWidthF(handle))
    const height_pt = round(m._FPDF_GetPageHeightF(handle))
    const textPage = m._FPDFText_LoadPage(handle)
    let text = ''
    if (textPage) {
      try {
        text = pageText(m, textPage)
      } finally {
        m._FPDFText_ClosePage(textPage)
      }
    }
    const { widgets, images } = pageContent(m, handle)
    const empty_reason: EmptyReason | undefined = text
      ? undefined
      : widgets
        ? 'form'
        : images
          ? 'scan'
          : 'blank'
    return {
      page,
      width_pt,
      height_pt,
      ...clipText(text, maxChars),
      ...(empty_reason ? { empty_reason } : {}),
      widgets,
    }
  } finally {
    m._FPDF_ClosePage(handle)
  }
}

/** Whole textpage in content order; pdfium hands back UTF-16LE with \r\n line breaks and a NUL terminator. */
function pageText(m: PdfiumModule, textPage: number): string {
  const count = m._FPDFText_CountChars(textPage)
  if (count <= 0) return ''
  return extract.withAlloc(m, (count + 1) * 2, (buf) => {
    const written = m._FPDFText_GetText(textPage, 0, count, buf)
    if (written <= 0) return ''
    return new TextDecoder('utf-16le')
      .decode(m.HEAPU8.subarray(buf, buf + written * 2))
      .replace(/\0+$/, '')
      .replace(/\r\n?/g, '\n')
      .trimEnd()
  })
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}

export type PdfTarget = 'docx' | 'pptx' | 'xlsx'

interface PdfConvertOutcome {
  bytes: Uint8Array
  pages: number
  warnings: string[]
}

export async function convertPdf(
  bytes: Uint8Array,
  target: PdfTarget,
  opts: { password?: string; onProgress?: (page: number, total: number) => void },
): Promise<PdfConvertOutcome> {
  const pdfium = await loadPdfium()
  // a conversion copies the content: refused without the copy permission, as the editor does
  const { pdfCopyAllowed } = await import('@gladoffice/pdf/headless')
  let copy: boolean
  try {
    copy = await pdfCopyAllowed(bytes, opts.password)
  } catch (err) {
    throw engineLoadError(err)
  }
  if (!copy)
    throw new CliError(
      EXIT.usage,
      "the PDF's permissions do not allow copying its content: the owner password is required",
      undefined,
      { reason: 'unsupported', suggestion: 'pass the owner password with --password' },
    )
  const engine = ocr()
  const convertOpts = {
    pdfium,
    ...(engine ? { ocr: engine } : {}),
    ...(opts.onProgress ? { onProgress: opts.onProgress } : {}),
    ...(opts.password !== undefined ? { password: opts.password } : {}),
  }
  switch (target) {
    case 'docx': {
      const r = await convertPdfToDocx(bytes, convertOpts)
      return { bytes: r.docx, pages: r.pages, warnings: r.warnings }
    }
    case 'pptx': {
      const r = await convertPdfToPptx(bytes, convertOpts)
      return { bytes: r.pptx, pages: r.pages, warnings: r.warnings }
    }
    case 'xlsx': {
      const r = await convertPdfToXlsx(bytes, convertOpts)
      return { bytes: r.xlsx, pages: r.pages, warnings: r.warnings }
    }
  }
}

/**
 * The editor engine's load errors as pdf2docx's, so every command explains them alike, and its
 * refusals (UNSUPPORTED) as usage errors.
 */
export function engineLoadError(err: unknown): unknown {
  const code = (err as { code?: string })?.code
  if (code === 'NEEDS_PASSWORD' || code === 'WRONG_PASSWORD')
    return new PdfLoadError('password-required', 0)
  if (code === 'INVALID_FILE' || code === 'UNSUPPORTED_SECURITY')
    return new PdfLoadError(code === 'INVALID_FILE' ? 'corrupt' : 'unsupported', 0)
  // the engine's refusals (the copy permission) are written for the user
  if (code === 'UNSUPPORTED')
    return new CliError(EXIT.usage, (err as Error).message, undefined, { reason: 'unsupported' })
  return err
}

/** A PDF that will not load, as the CLI answers it: a password to give or to check, or an unreadable file. */
export function pdfLoadCliError(err: unknown, password: string | undefined): unknown {
  if (!(err instanceof PdfLoadError)) return err
  if (err.code === 'password-required') {
    return password === undefined
      ? new CliError(EXIT.usage, 'the PDF is encrypted', undefined, {
          reason: 'missing_argument',
          suggestion: 'pass --password <pw>',
        })
      : new CliError(EXIT.usage, 'wrong password for this PDF', undefined, {
          reason: 'invalid_argument',
          suggestion: 'check the --password value',
        })
  }
  // a damaged file is invalid; a security handler PDFium lacks is never readable here
  return new CliError(EXIT.file, `not a readable PDF (${err.code})`, undefined, {
    reason: err.code === 'corrupt' ? 'invalid_file' : 'unsupported',
  })
}
