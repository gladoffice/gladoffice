// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF area's headless exports (exports/types.ts; docs/spec/conversions.md, Headless
 * exports, PDF editor): loaded on first use. Markdown, HTML and text are laid out by the PDF
 * editor's Add files code on a page of a local browser (src/pdf-page.ts); a picture becomes
 * a page by its Images → PDF, and a PDF's pages become pictures or text by its Convert tab,
 * both with the engine's PDFium in Node (`@gladoffice/pdf/headless`).
 */
import { readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { zipSync } from 'fflate'
import { flagString } from '../args'
import { findBrowser, fileType } from '../formats/diagrams'
import { pictureBrowser } from '../formats/image-browser'
import { loadPicture } from '../formats/image-file'
import { ocrForConversion } from '../formats/ocr-node'
import { engineLoadError, loadPdfium, pdfLoadCliError, pdfLossWarnings } from '../formats/pdf'
import { readInput } from '../fs'
import { pdfiumWasmPath } from '../resources'
import { CliError, EXIT } from '../result'
import { imageDpiFromBytes } from '@gladoffice/pptx-render/image-dpi'
import { withoutHiddenColour } from '@gladoffice/cutout/colour'
import type { HtmlPdfArgs } from '../pdf-page'
import { needBrowser, pagePdf, pagesOf } from './office'
import { jpegQuality, scale, writePagePictures } from './page-pictures'
import { LAID_OUT } from './pdf-routes'
import type { ExportCall, Produced } from './types'

/** Convert › To Images' resolution, the images zip's (apps/pdf/src/web/control-export.ts) */
const IMAGES_DPI = 150
/** Add files' paper and HTML margin in points (apps/pdf/src/app/add-files) */
const LAYOUT = { paper: 'a4', margin: 36 } as const

export async function produce(call: ExportCall): Promise<Produced> {
  if (call.to === 'pdf') return LAID_OUT.includes(call.from) ? laidOut(call) : picture(call)
  const password = flagString(call.args, 'password')
  await loadPdfium()
  const headless = await import('@gladoffice/pdf/headless')
  const read = readInput(call.input)
  try {
    if (call.to === 'txt') {
      // scanned pages recognized first (docs/spec/pdf-agent.md, OCR without the app)
      const bytes = await ocrForConversion(read, password, call.args, call.ctx)
      const text = await headless.pdfDocumentText(bytes, password)
      for (const warning of await pdfLossWarnings(bytes, 'txt', password)) call.ctx.warn(warning)
      return {
        bytes: new TextEncoder().encode(text),
        detail: { pages: text.split('\n\f\n').length },
      }
    }
    return await pagePictures(call, read, password, headless)
  } catch (err) {
    throw pdfLoadCliError(engineLoadError(err), password)
  }
}

type Headless = typeof import('@gladoffice/pdf/headless')

/** Convert › To Images: every page as a PNG in one zip, or a file per page (png, jpg) */
async function pagePictures(
  { input, to, output, args, ctx }: ExportCall,
  bytes: Uint8Array,
  password: string | undefined,
  headless: Headless,
): Promise<Produced> {
  const jpeg = to === 'jpg'
  const quality = jpeg ? jpegQuality(args) : undefined
  const dpi = to === 'zip' ? IMAGES_DPI : 72 * scale(args)
  const browser = jpeg ? pictureBrowser(ctx.env) : undefined
  const files: Uint8Array[] = []
  try {
    const pages = await headless.pdfPagePixels(
      bytes,
      dpi,
      async (page) => {
        files.push(
          browser
            ? await browser.encode(
                {
                  width: page.width,
                  height: page.height,
                  data: new Uint8ClampedArray(
                    page.rgba.buffer,
                    page.rgba.byteOffset,
                    page.rgba.length,
                  ),
                },
                'image/jpeg',
                quality!,
              )
            : await headless.encodeRgbaAsPng(page),
        )
      },
      {
        ...(password !== undefined ? { password } : {}),
        onProgress: (done, total) => ctx.log(`page ${done}/${total}`),
      },
    )
    if (to === 'zip') {
      const stem = basename(input, extname(input))
      return {
        bytes: zipSync(Object.fromEntries(files.map((file, i) => [`${stem}-${i + 1}.png`, file])), {
          level: 0,
        }),
        detail: { format: 'zip', pages, dpi },
      }
    }
    const written = await writePagePictures(input, output, to, files, args, ctx)
    return {
      output: written.output,
      detail: {
        format: to,
        pages,
        files: written.files,
        dpi,
        ...(quality !== undefined ? { quality } : {}),
      },
    }
  } finally {
    await browser?.close()
  }
}

/** `--page-size`: Batch convert's Page size for pictures (conversions.md, 10.2) */
const PAGE_SIZES = ['fit', 'a4', 'letter'] as const

/** `--dpi`, else the picture's own resolution (PNG pHYs, JPEG JFIF or EXIF), else 96 */
function pictureDpi(args: ExportCall['args'], bytes: Uint8Array): number {
  const raw = flagString(args, 'dpi')
  if (raw === undefined) return imageDpiFromBytes(bytes)?.x ?? 96
  const dpi = Number(raw)
  if (!(dpi >= 1 && dpi <= 9600))
    throw new CliError(EXIT.usage, `--dpi ${raw} is not a number from 1 to 9600`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'try --dpi 300',
    })
  return dpi
}

/** `--page-size`, checked */
export function pageSizeOf(args: ExportCall['args']): (typeof PAGE_SIZES)[number] {
  const pageSize = (flagString(args, 'page-size') ?? 'fit') as (typeof PAGE_SIZES)[number]
  if (!PAGE_SIZES.includes(pageSize))
    throw new CliError(EXIT.usage, `--page-size ${pageSize} is not fit, a4 or letter`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'try --page-size a4',
    })
  return pageSize
}

/** Images → PDF: one page the size of the picture at its dpi, or on A4 or Letter, a JPEG's own bytes in it (Batch convert's start values) */
async function picture({ input, args, ctx }: ExportCall): Promise<Produced> {
  const pageSize = pageSizeOf(args)
  await loadPdfium()
  const { imagesToPdf, jpegSize } = await import('@gladoffice/pdf/headless')
  const bytes = readInput(input)
  const name = basename(input)
  const jpeg = jpegSize(bytes)
  const dpi = pictureDpi(args, bytes)
  const made = (pdf: Uint8Array, width: number, height: number): Produced => ({
    bytes: pdf,
    detail: {
      pages: 1,
      width,
      height,
      page_size: pageSize,
      ...(pageSize === 'fit' ? { dpi } : {}),
    },
  })
  if (jpeg)
    try {
      return made(
        await imagesToPdf([{ name, jpeg: bytes, ...jpeg, dpi }], { pageSize }),
        jpeg.width,
        jpeg.height,
      )
    } catch (err) {
      // a JPEG PDFium does not embed goes in as its pixels, as the app's Images → PDF
      if ((err as { code?: string }).code !== 'INTERNAL') throw err
    }
  const browser = pictureBrowser(ctx.env)
  try {
    // every pixel: the page is the picture's size (the app's Images → PDF does not fit it)
    const flat = withoutHiddenColour(
      (await loadPicture(input, browser, ctx, bytes, false)).doc.flatten(),
    )
    const pdf = await imagesToPdf(
      [{ name, width: flat.width, height: flat.height, rgba: flat.data, dpi }],
      { pageSize },
    )
    return made(pdf, flat.width, flat.height)
  } finally {
    await browser.close()
  }
}

/** Add files' Markdown, HTML (and plain text) layout, on a page of a local browser */
async function laidOut({ input, from, ctx }: ExportCall): Promise<Produced> {
  const maker = "the PDF editor's HTML layout"
  const executable = needBrowser(`a PDF of .${from} is laid out by ${maker}`, () =>
    findBrowser(ctx.env),
  )
  const args: HtmlPdfArgs = {
    kind: from === 'txt' ? 'text' : from.startsWith('htm') ? 'html' : 'markdown',
    ...LAYOUT,
  }
  const wasm = readFileSync(pdfiumWasmPath())
  const { bytes } = await pagePdf<{ bytes: number }>(
    executable,
    'pdf',
    readInput(input),
    `gladofficeHtmlPdf(${JSON.stringify(args)})`,
    maker,
    ctx,
    {
      onProgress: (done, total) => ctx.log(`page ${done}/${total}`),
      extra: (at) =>
        at === '/asset/pdfium.wasm' ? { bytes: wasm, type: fileType('pdfium.wasm') } : undefined,
    },
  )
  return { bytes, detail: { ...(await pagesOf(bytes)), via: 'browser' } }
}
