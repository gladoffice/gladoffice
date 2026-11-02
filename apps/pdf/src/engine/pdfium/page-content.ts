// SPDX-License-Identifier: Apache-2.0
/** What a page is made of: pictures and text, as scanned-page checks need it. */
import type { PdfDocument } from './document';
import { extractPageText, FPDF_PAGEOBJ_FORM, FPDF_PAGEOBJ_IMAGE } from './text';

function hasImage(doc: PdfDocument, parent: number, form: boolean): boolean {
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

/** Whether a page draws a picture, also inside form XObjects. */
export function pageHasImage(doc: PdfDocument, index: number): boolean {
  return hasImage(doc, doc.page(index), false);
}

/**
 * A PDF that looks scanned: none of its first `pages` pages has text, and one of them
 * has a picture (docs/spec/editors.md, PDF ribbon and adding pages).
 */
export function looksScanned(doc: PdfDocument, pages = 5): boolean {
  const count = Math.min(pages, doc.pageCount);
  let picture = false;
  for (let i = 0; i < count; i++) {
    if (extractPageText(doc, i).trim()) return false;
    picture ||= pageHasImage(doc, i);
  }
  return picture;
}
