// SPDX-License-Identifier: Apache-2.0
// `@gladoffice/pdf-vector`: the one importer of `.ai` and PDF vector art the SVG Vector
// editor, the CLI and MCP share (docs/spec/svg-editor.md, Import of .ai and PDF).
import { pdfToSvg, type PdfToSvgOptions, type PdfToSvgResult } from './convert'
import type { VectorPdfium } from './pdfium'

export { DEFAULT_BUDGET, pdfToSvg } from './convert'
export type { PdfToSvgOptions, PdfToSvgResult, SvgPage } from './convert'
export type { VectorPdfium } from './pdfium'

/** what each `SvgPage.warnings` code means, in English (the editor has its own strings) */
export const WARNING_TEXT: Readonly<Record<string, string>> = {
  shading: 'a shading that could not be read is left out',
  pattern: 'pattern fills other than gradients are left out (the shapes keep no fill)',
  mesh: 'mesh gradients are left out',
  mask: 'soft masks are left out; what they faded or cut out is drawn whole',
  text: 'some text has no outlines to import and is left out',
  simplified: 'some effects could not be imported exactly; they are drawn simpler',
  picture: 'a picture could not be read and is left out',
  rotated: 'the page is turned in the file; it is imported unturned',
  budget: 'the file holds more than one import takes; the rest is left out',
  large:
    'the file is too large to read its gradients, blend modes and soft masks; they are drawn plain',
}

export type VectorImportErrorCode = 'ai-without-pdf' | 'postscript' | 'not-pdf'

/** A file this importer cannot read, with why, so each caller words it its own way. */
export class VectorImportError extends Error {
  constructor(readonly code: VectorImportErrorCode) {
    super(
      code === 'ai-without-pdf'
        ? 'this Illustrator file was saved without PDF content: re-save it in Illustrator with "Create PDF Compatible File" on'
        : code === 'postscript'
          ? 'this is a PostScript file (EPS, or Illustrator before CS), which GladOffice does not read: save it as PDF or as an Illustrator file with "Create PDF Compatible File" on'
          : 'this file is neither a PDF nor an Illustrator file with PDF content',
    )
    this.name = 'VectorImportError'
  }
}

const startsWith = (bytes: Uint8Array, text: string, within = 1024): boolean => {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, within))
  return head.includes(text)
}

/**
 * What Illustrator writes as the only page of an `.ai` saved without "Create PDF
 * Compatible File": the drawing itself is in its private data, which only Illustrator reads.
 */
const NO_PDF_CONTENT = /saved\s+without\s+PDF\s+Content/i

function firstPageText(m: VectorPdfium, doc: number): string {
  const page = m._FPDF_LoadPage(doc, 0)
  if (!page) return ''
  const textPage = m._FPDFText_LoadPage(page)
  try {
    const count = textPage ? m._FPDFText_CountChars(textPage) : 0
    let text = ''
    for (let i = 0; i < count && i < 2000; i++)
      text += String.fromCodePoint(m._FPDFText_GetUnicode(textPage, i) || 32)
    return text
  } finally {
    if (textPage) m._FPDFText_ClosePage(textPage)
    m._FPDF_ClosePage(page)
  }
}

/**
 * An `.ai` or a PDF as SVG pages. A PostScript file (EPS, an `.ai` from before CS) and an
 * `.ai` without its PDF part throw a VectorImportError; a damaged or locked PDF throws
 * pdf2docx's PdfLoadError.
 */
export async function vectorFileToSvg(
  m: VectorPdfium,
  bytes: Uint8Array,
  options: PdfToSvgOptions = {},
): Promise<PdfToSvgResult> {
  if (!startsWith(bytes, '%PDF-')) {
    throw new VectorImportError(startsWith(bytes, '%!PS') ? 'postscript' : 'not-pdf')
  }
  return pdfToSvg(m, bytes, options, (doc) => {
    if (NO_PDF_CONTENT.test(firstPageText(m, doc))) throw new VectorImportError('ai-without-pdf')
  })
}
