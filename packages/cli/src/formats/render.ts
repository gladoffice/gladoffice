// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { mkdirSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { absolutePath, assertAllowed, readInput, writeChecked, type PathContext } from '../fs'
import { CliError, EXIT } from '../result'
import { rasterizePdf } from './slide-spec'
import { OFFICE_PDF_EDITOR } from '../exports/office-routes'
import type { PdfMarkup } from '@gladoffice/platform/export-settings'
import type { CommandContext } from '../registry'

/** Rasterized directly with PDFium; other formats need the app's page layout. */
export const RENDERABLE = ['pdf']

/** Laid out by their editor in a local browser into a PDF first (exports/office.ts). */
export const OFFICE_RENDERABLE = Object.keys(OFFICE_PDF_EDITOR)

export interface RenderOptions {
  outDir: string
  scale: number
  /** 0-based page to render; all pages when absent */
  only?: number
  /** how the caller named the page flag, for the out-of-range message */
  range?: { flag: string; oneBased: boolean }
  /** a .glad: the frame this many ms in (a video's clock, or the page's with `only`) */
  time?: number
  /**
   * a .glad: frames over time (docs/spec/video.md, 6) on the same clock, every `every` ms
   * from 0, or every `step` ms within `span` around `around`
   */
  frames?: { every: number } | { around: number; step: number; span: number }
  /** a .glad video's frames on its clock: a frame inside a transition draws it */
  transitions?: boolean
  /** a .glad's code elements drawn by their own code at the moment (code-layer.md, 8) */
  runCode?: boolean
  /** a .docx's comments and revisions (docs-pdf-export.md, Markup) */
  markup?: PdfMarkup
  log: (message: string) => void
}

export interface RenderedFile {
  page: number
  path: string
  width: number
  height: number
  /** a frame's ms on its page's clock */
  time?: number
  /** a frame's ms on the clock it was asked on (the video's, or the page's with a page) */
  at?: number
}

export function parseScale(raw: string | undefined): number {
  const scale = raw === undefined ? 1 : Number(raw)
  if (!(scale > 0 && scale <= 4))
    throw new CliError(EXIT.usage, '--scale must be between 0 and 4', undefined, {
      reason: 'invalid_argument',
    })
  return scale
}

export function outputDirectory(spec: string | undefined, ctx: PathContext): string {
  if (!spec)
    throw new CliError(EXIT.usage, 'missing --out <directory>', undefined, {
      reason: 'missing_argument',
    })
  const dir = absolutePath(spec, ctx)
  return assertAllowed(dir, ctx.env, 'write')
}

/**
 * One PNG per page of a PDF, rasterized with PDFium; a Word or Excel file's pages are its
 * editor's PDF (exports/office.ts). Files are `<stem>-NN.png`, NN 1-based, in `outDir`.
 */
export async function renderToPngs(
  path: string,
  ctx: PathContext & Pick<CommandContext, 'warn'>,
  opts: RenderOptions,
): Promise<RenderedFile[]> {
  const ext = extname(path).slice(1).toLowerCase()
  const office = OFFICE_RENDERABLE.includes(ext)
  if (!RENDERABLE.includes(ext) && !office) {
    throw new CliError(
      EXIT.usage,
      `cannot render .${ext || '?'} outside the GladOffice app: render takes a PDF, a Word or Excel file (.docx, .xlsx), a PowerPoint deck (.pptx, .pptm, .ppsx, .potx) or a GladOffice design (.glad)`,
      { supported: [...RENDERABLE, ...OFFICE_RENDERABLE, 'pptx', 'pptm', 'ppsx', 'potx', 'glad'] },
      {
        reason: 'unsupported',
        suggestion:
          ext === 'svg'
            ? 'an SVG is already a picture: open it in a browser, or run `gladoffice svg read` for its layers'
            : 'export the document to PDF in the GladOffice app, then render the PDF',
      },
    )
  }
  let pdf: Uint8Array
  if (office) {
    const { noteWarnings, officePdf } = await import('../exports/office')
    const made = await officePdf(path, ctx, opts.markup ? { markup: opts.markup } : {})
    for (const warning of noteWarnings(made.notes)) ctx.warn(warning)
    pdf = made.bytes
  } else pdf = readInput(path)
  const pages = await rasterizePdf(pdf, opts.scale, opts.only, opts.range)
  mkdirSync(opts.outDir, { recursive: true })
  const stem = basename(path, extname(path))
  const written = []
  for (const p of pages) {
    const out = assertAllowed(
      join(opts.outDir, `${stem}-${String(p.index + 1).padStart(2, '0')}.png`),
      ctx.env,
      'write',
    )
    await writeChecked(out, p.png)
    written.push({ page: p.index, path: out, width: p.width, height: p.height })
  }
  return written
}
