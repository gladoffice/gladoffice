// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * Own-origin URLs for attachment extraction. The files are the ones the Docs image
 * export (pdf.js worker) and the web build (`pdfjs/<version>/cmaps` and `standard_fonts`)
 * already ship; OCR takes the shared ones (`@gladoffice/ocr/browser-assets`). Importing this
 * module only resolves URL strings; nothing is fetched until extraction needs it.
 */
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

interface AttachmentAssetUrls {
  pdfWorker: string
  cMapUrl: string
  standardFontDataUrl: string
}

export function attachmentAssetUrls(base: string, pdfjsVersion: string): AttachmentAssetUrls {
  const at = (path: string) => new URL(path, base).href
  return {
    pdfWorker: at(pdfWorkerUrl),
    cMapUrl: at(`pdfjs/${pdfjsVersion}/cmaps/`),
    standardFontDataUrl: at(`pdfjs/${pdfjsVersion}/standard_fonts/`),
  }
}
