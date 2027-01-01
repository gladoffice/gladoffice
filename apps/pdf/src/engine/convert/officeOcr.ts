// SPDX-License-Identifier: Apache-2.0
import { PdfDocument } from '../pdfium/document';
import { extractPageText, FPDF_PAGEOBJ_TEXT } from '../pdfium/text';
import { scannedPages } from '../pdfium/page-content';
import { generateContent } from '../pdfium/objects';
import { ocrPages, type OcrAssets } from '../ocr';
import type { OcrPass } from '@gladoffice/ocr';

interface OfficeOcrOptions {
  assets: OcrAssets;
  langs?: string[];
  /** an encrypted source's; the copy comes back without its security */
  password?: string;
  /** at most this many OCR workers; the OCR's own rule when absent */
  workers?: number | undefined;
  onProgress?: (page: number, total: number) => void;
}

/**
 * A page that reads worse than this is a photo, not a scan: photos and drawings read as
 * random letters score 42 to 48, printed pages 93 and more.
 */
const PAGE_OF_TEXT = 60;
/**
 * The large model says nothing of what it is unsure of, so the words of a sign in a photo score
 * as a page does: its page of text has this many letters over this share of the page as well.
 */
const PAGE_LETTERS = 60;
const PAGE_SHARE = 0.03;

function isPageOfText({ score, large, words, width, height }: OcrPass): boolean {
  if (score < PAGE_OF_TEXT) return false;
  if (!large) return true;
  const letters = words.reduce((n, w) => n + (w.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0), 0);
  const covered = words.reduce((sum, w) => sum + (w.x1 - w.x0) * (w.y1 - w.y0), 0);
  return letters >= PAGE_LETTERS && covered >= PAGE_SHARE * width * height;
}

/** Recognize only image pages without text, on a disposable conversion copy. */
export async function prepareOfficePdf(
  bytes: Uint8Array,
  options: OfficeOcrOptions,
): Promise<Uint8Array> {
  const doc = await PdfDocument.open(bytes, options.password);
  try {
    const pages = scannedPages(doc);
    if (!pages.length) return bytes;
    const result = await ocrPages(doc, pages, {
      assets: options.assets,
      langs: options.langs,
      workers: options.workers,
      skipPagesWithText: false,
      isText: isPageOfText,
      // pages are read several at once: the first page not yet done keeps the count going forward
      onProgress: ({ done }) =>
        options.onProgress?.(pages[Math.min(done, pages.length - 1)]! + 1, doc.pageCount),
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
