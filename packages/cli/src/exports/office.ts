// SPDX-License-Identifier: Apache-2.0
/**
 * The office area's headless exports (exports/types.ts; docs/spec/conversions.md, Word and
 * Excel to PDF): loaded on first use. A Word or Excel file opens in its own editor on a page
 * of a local Chrome, Chromium or Edge (office-page.mjs, src/office-page.ts) and that
 * editor's Export PDF writes the file, which comes back through the headless export's
 * chunks (formats/headless-export.ts). The page fetches only what this process answers:
 * the input, the editor's own files and the GladOffice fonts.
 */
import { basename, extname, join } from 'node:path'
import { readFileSync, existsSync } from 'node:fs'
import { readInput, type PathContext } from '../fs'
import { DiagramBrowser, findBrowser, type ServedFile } from '../formats/diagrams'
import { runPageExport } from '../formats/headless-export'
import { hostedFontsDir, officePage } from '../resources'
import { CliError, EXIT, type Warning } from '../result'
import { OFFICE_PDF_EDITOR } from './office-routes'
import type { ExportCall, Produced } from './types'

/** the app's hidden editor size (shell.md, Office files to PDF) */
const VIEWPORT = { width: 1280, height: 900 }
/** how long the editor may take to open the file before its export starts */
const OPEN_WAIT_MS = 120_000

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
}

export interface OfficePdf {
  bytes: Uint8Array
  /** the alerts the editor showed while opening or exporting */
  notes: string[]
}

/** The PDF the file's editor exports (Docs for .docx, Sheets for .xlsx). */
export async function officePdf(
  path: string,
  ctx: PathContext,
  opts: { onProgress?: (done: number, total: number) => void } = {},
  find: () => string | null = () => findBrowser(ctx.env),
): Promise<OfficePdf> {
  const ext = extname(path).slice(1).toLowerCase()
  const kind = OFFICE_PDF_EDITOR[ext as keyof typeof OFFICE_PDF_EDITOR]
  if (!kind)
    throw new CliError(EXIT.usage, `cannot lay out .${ext} as pages`, undefined, {
      reason: 'unsupported',
    })
  const executable = find()
  if (!executable)
    throw new CliError(
      EXIT.usage,
      `a PDF of .${ext} is laid out by the GladOffice ${kind === 'docs' ? 'Docs' : 'Sheets'} editor in Chrome, Chromium or Edge, and none was found`,
      undefined,
      {
        reason: 'unsupported',
        suggestion:
          'install Chrome or Chromium, or set CHROME_PATH to the browser; or export the PDF in the GladOffice app',
      },
    )
  const input = readInput(path)
  const page = await officePage(kind)
  const fonts = hostedFontsDir(ctx.env)
  const serve = (at: string): ServedFile | undefined => {
    if (at === '/input') return { body: input, type: 'application/octet-stream' }
    const name = decodeURIComponent(at.slice(at.lastIndexOf('/') + 1))
    const type = TYPES[extname(name).toLowerCase()] ?? 'application/octet-stream'
    if (at.startsWith('/asset/')) {
      const body = page.file(name)
      return body ? { body, type } : undefined
    }
    // the GladOffice fonts: /fonts/<family slug>/<file>, the editor's font site
    const font = /^\/fonts\/([\w-]+)\/([\w.-]+)$/.exec(decodeURIComponent(at))
    const file = font && fonts ? join(fonts, font[1]!, font[2]!) : undefined
    return file && existsSync(file) ? { body: readFileSync(file), type } : undefined
  }
  const browser = await DiagramBrowser.launch(executable, async () => page.code, {
    secure: true,
    serve,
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
    const { made, bytes } = await runPageExport<{ bytes: number; notes: string[] }>(
      browser,
      `gladofficeOfficePdf(${JSON.stringify({ name: basename(path), waitMs: OPEN_WAIT_MS })})`,
      { ...(opts.onProgress ? { onProgress: opts.onProgress } : {}), stallMs: OPEN_WAIT_MS },
    )
    if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-')
      throw new CliError(EXIT.conversion, 'the editor did not return a PDF', undefined, {
        reason: 'conversion_failed',
      })
    return { bytes, notes: made.notes }
  } finally {
    await browser.close()
  }
}

/** Page count and the distinct page sizes in points, rounded, in page order. */
async function pagesOf(bytes: Uint8Array) {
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

export async function produce(call: ExportCall): Promise<Produced> {
  if (call.to !== 'pdf')
    throw new CliError(EXIT.usage, `cannot export .${call.from} to .${call.to}`, undefined, {
      reason: 'unsupported',
    })
  const made = await officePdf(call.input, call.ctx, {
    onProgress: (done, total) => call.ctx.log(`page ${done}/${total}`),
  })
  for (const warning of noteWarnings(made.notes)) call.ctx.warn(warning)
  return {
    bytes: made.bytes,
    detail: { ...(await pagesOf(made.bytes)), via: 'browser' },
  }
}
