// SPDX-License-Identifier: Apache-2.0
import { PdfDocument } from '../pdfium/document';
import {
  extractPageText,
  FPDF_PAGEOBJ_IMAGE,
  FPDF_PAGEOBJ_FORM,
  FPDF_PAGEOBJ_TEXT,
} from '../pdfium/text';
import { generateContent } from '../pdfium/objects';
import { ocrPages, type OcrAssets } from '../ocr';

interface OfficeOcrOptions {
  assets: OcrAssets;
  langs?: string[];
  onProgress?: (page: number, total: number) => void;
}

function hasImage(doc: PdfDocument, parent: number, form = false): boolean {
  const m = doc.m;
  const count = form ? m.FPDFFormObj_CountObjects(parent) : m.FPDFPage_CountObjects(parent);
  for (let i = 0; i < count; i++) {
    const object = form ? m.FPDFFormObj_GetObject(parent, i) : m.FPDFPage_GetObject(parent, i);
    const type = m.FPDFPageObj_GetType(object);
    if (type === FPDF_PAGEOBJ_IMAGE) return true;
    if (type === FPDF_PAGEOBJ_FORM && hasImage(doc, object, true)) return true;
  }
  return false;
}

/** Recognize only image pages without text, on a disposable conversion copy. */
export async function prepareOfficePdf(
  bytes: Uint8Array,
  options: OfficeOcrOptions,
): Promise<Uint8Array> {
  const doc = await PdfDocument.open(bytes);
  try {
    const pages: number[] = [];
    for (let page = 0; page < doc.pageCount; page++) {
      if (!extractPageText(doc, page).trim() && hasImage(doc, doc.page(page))) pages.push(page);
      doc.releasePage(page);
    }
    if (!pages.length) return bytes;
    const result = await ocrPages(doc, pages, {
      assets: options.assets,
      langs: options.langs,
      skipPagesWithText: false,
      onProgress: ({ page }) => options.onProgress?.(page + 1, doc.pageCount),
    });
    for (const index of pages) {
      if (!extractPageText(doc, index).trim()) continue;
      const page = doc.page(index);
      // These pages had no text before OCR. Keep only the new, visible text;
      // otherwise the Office converter can bake the scan into a background.
      for (let i = doc.m.FPDFPage_CountObjects(page) - 1; i >= 0; i--) {
        const object = doc.m.FPDFPage_GetObject(page, i);
        if (doc.m.FPDFPageObj_GetType(object) === FPDF_PAGEOBJ_TEXT) {
          doc.m.FPDFTextObj_SetTextRenderMode(object, 0);
        } else {
          doc.m.FPDFPage_RemoveObject(page, object);
          doc.m.FPDFPageObj_Destroy(object);
        }
      }
      generateContent(doc, index);
      doc.releasePage(index);
    }
    return result.words ? doc.saveWithoutSecurity() : bytes;
  } finally {
    doc.dispose();
  }
}
