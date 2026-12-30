// SPDX-License-Identifier: Apache-2.0
// The page side of Markdown, HTML and text to PDF (exports/pdf.ts; docs/spec/conversions.md,
// Headless exports, PDF editor): the PDF editor's Add files layout (`layoutHtml`, `htmlToPdf`)
// with the engine's PDFium, bundled by office-page.mjs. The file comes from the CLI at
// /input and PDFium's WebAssembly at /asset/pdfium.wasm; the PDF goes back through the
// headless export's chunks (design-page-export.ts).
import { htmlToPdf, layoutHtml } from '@gladoffice/pdf/html-pdf'
import { configurePdfium } from '@gladoffice/platform/pdfium'
import { exportProgress, keepExport, startExport } from './design-page-export'

/** what the CLI asks for: how the text is read, and Add files' paper and margin (pt) */
export interface HtmlPdfArgs {
  kind: 'html' | 'markdown' | 'text'
  paper: 'a4' | 'letter'
  margin: number
}

async function htmlPdf(args: HtmlPdfArgs): Promise<{ bytes: number }> {
  startExport()
  const response = await fetch('/input')
  if (!response.ok) throw new Error('the file could not be read')
  configurePdfium({ wasmUrl: new URL('/asset/pdfium.wasm', location.href).href })
  const html = await layoutHtml(await response.text(), args.kind)
  const bytes = await htmlToPdf(html, {
    pageSize: args.paper,
    margin: args.margin,
    onProgress: exportProgress,
  })
  return { bytes: keepExport(bytes) }
}

Object.assign(globalThis, { gladofficeHtmlPdf: htmlPdf })
