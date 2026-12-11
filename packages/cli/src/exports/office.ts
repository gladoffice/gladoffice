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
import { readInput, type PathContext } from '../fs'
import {
  DiagramBrowser,
  fileType,
  findBrowser,
  localFile,
  type PageFiles,
} from '../formats/diagrams'
import { woff2ToSfntWith } from '@gladoffice/fonts/woff2'
import { PDF_MARKUP, type PdfMarkup } from '@gladoffice/platform/export-settings'
import { flagString } from '../args'
import { loadFontkit } from '@gladoffice/pdf-text/faces'
import { runPageExport } from '../formats/headless-export'
import { hostedFontsDir, officePageFiles } from '../resources'
import { CliError, EXIT, type Warning, unavailable, BROWSER_INSTALL_HINT } from '../result'
import { OFFICE_PDF_EDITOR } from './office-routes'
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
}

/** The PDF the file's editor exports (Docs for .docx, Sheets for .xlsx). */
export async function officePdf(
  path: string,
  ctx: PathContext,
  opts: {
    onProgress?: (done: number, total: number) => void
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
  const { made, bytes } = await pagePdf<{ bytes: number; notes: string[] }>(
    executable,
    kind,
    input,
    `gladofficeOfficePdf(${JSON.stringify({ name: basename(path), waitMs: OPEN_WAIT_MS, ...(opts.markup ? { markup: opts.markup } : {}) })})`,
    editor,
    ctx,
    { ...(opts.onProgress ? { onProgress: opts.onProgress } : {}), stallMs: OPEN_WAIT_MS },
  )
  return { bytes, notes: made.notes }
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
    const font = /^\/fonts\/([\w-]+\/[\w.-]+)$/.exec(at)
    return font ? localFile(fonts, font[1]!) : undefined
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

export async function produce(call: ExportCall): Promise<Produced> {
  if (call.to !== 'pdf')
    throw new CliError(EXIT.usage, `cannot export .${call.from} to .${call.to}`, undefined, {
      reason: 'unsupported',
    })
  const markup = flagString(call.args, 'markup') ?? 'all'
  if (
    !PDF_MARKUP.includes(markup as PdfMarkup) ||
    (call.from !== 'docx' && call.args.flags.markup !== undefined)
  )
    throw new CliError(EXIT.usage, `--markup ${markup}: a .docx takes all or none`, undefined, {
      reason: 'invalid_argument',
      suggestion:
        '--markup all (comments and revisions shown, the default) or none (the final text)',
    })
  const made = await officePdf(call.input, call.ctx, {
    onProgress: (done, total) => call.ctx.log(`page ${done}/${total}`),
    ...(call.from === 'docx' ? { markup: markup as PdfMarkup } : {}),
  })
  for (const warning of noteWarnings(made.notes)) call.ctx.warn(warning)
  return {
    bytes: made.bytes,
    detail: { ...(await pagesOf(made.bytes)), via: 'browser' },
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const OFFICE_EXPORT_WARNING_CODES = ['editor_notice'] as const
