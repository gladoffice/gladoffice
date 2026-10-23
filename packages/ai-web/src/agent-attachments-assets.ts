// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * Own-origin URLs for attachment extraction. The files are the ones the Docs image
 * export (pdf.js worker), the PDF editor's OCR (tesseract.js worker, core and
 * `pdf/tessdata`, see apps/pdf/src/engine/ocr/browserAssets.ts) and the web build
 * (`pdfjs/<version>/cmaps` and `standard_fonts`) already ship. Importing this module
 * only resolves URL strings; nothing is fetched until extraction needs it.
 */
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import tesseractWorkerUrl from 'tesseract.js/dist/worker.min.js?url'
import tesseractCoreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'

export interface AttachmentOcrAssets {
  workerPath: string
  corePath: string
  langPath: string
  /** `none`: the service worker keeps the language files, tesseract.js no copy of its own */
  cacheMethod?: string
}
export interface AttachmentAssetUrls {
  pdfWorker: string
  cMapUrl: string
  standardFontDataUrl: string
  ocr: AttachmentOcrAssets
}

export function attachmentAssetUrls(base: string, pdfjsVersion: string): AttachmentAssetUrls {
  const at = (path: string) => new URL(path, base).href
  return {
    pdfWorker: at(pdfWorkerUrl),
    cMapUrl: at(`pdfjs/${pdfjsVersion}/cmaps/`),
    standardFontDataUrl: at(`pdfjs/${pdfjsVersion}/standard_fonts/`),
    ocr: {
      workerPath: at(tesseractWorkerUrl),
      corePath: at(tesseractCoreUrl),
      // the build's content-named folder (apps/pdf/vite.gladoffice.ts)
      langPath: at(import.meta.env.GLADOFFICE_TESSDATA || 'pdf/tessdata'),
      cacheMethod: 'none',
    },
  }
}
