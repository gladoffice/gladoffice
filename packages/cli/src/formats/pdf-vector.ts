// SPDX-License-Identifier: Apache-2.0
// `convert x.ai --to svg`, `convert x.pdf --to svg`: one page's vector art as the SVG the
// SVG Vector editor's File › Import makes (docs/spec/svg-editor.md, Import of .ai and PDF).
import { PdfLoadError } from '@gladoffice/pdf2docx'
import type { VectorPdfium } from '@gladoffice/pdf-vector'
import { readInput } from '../fs'
import { CliError, EXIT, type Warning } from '../result'
import { loadPdfium, pdfLoadCliError } from './pdf'

/** svg apply's importVector reader: the editor's own page reader on the CLI's PDFium */
export async function readVectorPages(bytes: Uint8Array, name: string, pages: number[]) {
  const [{ vectorDrawings }, m] = await Promise.all([
    import('@gladoffice/svg/io/vector-file'),
    loadPdfium(),
  ])
  return vectorDrawings(m as VectorPdfium, bytes, name, pages)
}

/** `--pages`: the one page to write, 1-based (default 1) */
function pageFlag(value: string | undefined): number {
  if (value === undefined) return 0
  if (!/^\d+$/.test(value.trim()) || Number(value) < 1)
    throw new CliError(EXIT.usage, `--pages: ${value} is not one page number`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'an SVG holds one page: pass --pages <n>, such as --pages 2',
    })
  return Number(value) - 1
}

export async function vectorToSvg(
  input: string,
  options: { pages?: string; password?: string; warn: (warning: Warning) => void },
): Promise<{ bytes: Uint8Array; detail: Record<string, unknown> }> {
  const page = pageFlag(options.pages)
  const [{ vectorFileToSvg, VectorImportError, WARNING_TEXT }, { drawsAsItself }, m] =
    await Promise.all([
      import('@gladoffice/pdf-vector'),
      import('@gladoffice/fonts/hosted'),
      loadPdfium(),
    ])
  try {
    const result = await vectorFileToSvg(m as VectorPdfium, readInput(input), {
      pages: [page],
      keepsFont: drawsAsItself,
      ...(options.password !== undefined ? { password: options.password } : {}),
    })
    const svg = result.pages[0]
    if (!svg)
      throw new CliError(
        EXIT.usage,
        `--pages: the file has ${result.pageCount} page(s)`,
        { pages: result.pageCount },
        { reason: 'invalid_argument' },
      )
    for (const code of svg.warnings)
      options.warn({ code: `left_out_${code}`, message: WARNING_TEXT[code] ?? code })
    return {
      bytes: new TextEncoder().encode(svg.svg),
      detail: { page: page + 1, pages: result.pageCount, warnings: svg.warnings },
    }
  } catch (err) {
    if (err instanceof VectorImportError)
      throw new CliError(
        EXIT.conversion,
        err.message,
        { import_error: err.code },
        {
          reason: 'unsupported',
        },
      )
    if (err instanceof PdfLoadError) throw pdfLoadCliError(err, options.password)
    throw err
  }
}
