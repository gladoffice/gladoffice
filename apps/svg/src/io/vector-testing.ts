// SPDX-License-Identifier: Apache-2.0
// Test fixtures for Import Illustrator or PDF: PDFium from disk and small PDFs written with
// pdf-lib. Shared by the importer's and the menu's tests.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { VectorPdfium } from '@gladoffice/pdf-vector'
import { configurePdfium, getPdfium } from '@gladoffice/platform/pdfium'

export async function testPdfium(): Promise<VectorPdfium> {
  const require = createRequire(import.meta.url)
  configurePdfium({ wasmBinary: readFileSync(require.resolve('@embedpdf/pdfium/pdfium.wasm')) })
  return (await getPdfium()).pdfium as unknown as VectorPdfium
}

/** a PDF whose 200 × 100 pages draw these content streams (F1 is Helvetica) */
export async function testPdf(...streams: string[]): Promise<Uint8Array> {
  const lib = await import('pdf-lib')
  const doc = await lib.PDFDocument.create({ updateMetadata: false })
  const font = await doc.embedFont(lib.StandardFonts.Helvetica)
  for (const ops of streams) {
    const page = doc.addPage([200, 100])
    page.node.setFontDictionary(lib.PDFName.of('F1'), font.ref)
    page.node.addContentStream(doc.context.register(doc.context.flateStream(ops)))
  }
  return doc.save()
}
