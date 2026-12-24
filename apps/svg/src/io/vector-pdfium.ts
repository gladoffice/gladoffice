// SPDX-License-Identifier: Apache-2.0
// PDFium for Import Illustrator or PDF, in the import worker (vector-worker.ts): the shared
// loader (`@gladoffice/platform/pdfium`), apart from the importer so its tests load the wasm
// from disk instead of through the build's URL.
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url'
import type { VectorPdfium } from '@gladoffice/pdf-vector'
import { configurePdfium, getPdfium } from '@gladoffice/platform/pdfium'

/** the worker's PDFium, from the build's own copy of the wasm (no outside request) */
export async function loadPdfium(): Promise<VectorPdfium> {
  // a worker has no document: its own address is the base the build's URL is relative to
  configurePdfium({ wasmUrl: new URL(pdfiumWasmUrl, self.location.href).href })
  return (await getPdfium()).pdfium as unknown as VectorPdfium
}
