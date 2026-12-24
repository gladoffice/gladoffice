// SPDX-License-Identifier: Apache-2.0
import { ocrScale } from '../ocr/raster';
import { rectToDevice } from './coords';
import type { PdfDocument } from './document';
import { readPageImages } from './page-images';
import { renderPage } from './render';
import { FPDF_PAGEOBJ_FORM, FPDF_PAGEOBJ_TEXT, readLetters } from './text';

/** Two colours that differ by less, of 255, look the same. */
const VISIBLE = 8;

/**
 * Whether a letter on a picture is hidden, as the recognized text of a scan is: the page drawn
 * without its text looks the same there (docs/spec/editors/pdf.md, What redaction and Remove
 * metadata take out). Pages without a letter on a picture are not drawn.
 */
export function isScan(doc: PdfDocument, index: number): boolean {
  const m = doc.m;
  const pictures = readPageImages(doc, index).map(({ rect }) => rect);
  const letters = readLetters(doc, index).flatMap(({ text, box }) => {
    // spaces and control characters print nothing
    if (text.trim() <= ' ' || !box) return [];
    const [x, y] = [(box.left + box.right) / 2, (box.bottom + box.top) / 2];
    return pictures.some((p) => p.left <= x && x <= p.right && p.bottom <= y && y <= p.top)
      ? box
      : [];
  });
  if (!letters.length) return false;

  const show = (on: boolean, count: number, at: (i: number) => number) => {
    for (let i = 0; i < count; i++) {
      const object = at(i);
      const type = m.FPDFPageObj_GetType(object);
      if (type === FPDF_PAGEOBJ_TEXT) m.FPDFPageObj_SetIsActive(object, on);
      if (type === FPDF_PAGEOBJ_FORM)
        show(on, m.FPDFFormObj_CountObjects(object), (j) => m.FPDFFormObj_GetObject(object, j));
    }
  };
  const info = doc.pageInfo(index);
  const scale = ocrScale(info.width, info.height, 144);
  const draw = () => renderPage(doc, index, { scale, annotations: false, forms: false });
  const page = doc.page(index);
  const showText = (on: boolean) =>
    show(on, m.FPDFPage_CountObjects(page), (i) => m.FPDFPage_GetObject(page, i));
  const { data, width, height } = draw();
  showText(false);
  let bare: typeof data;
  try {
    bare = draw().data;
  } finally {
    showText(true);
  }
  return letters.some((box) => {
    const at = rectToDevice(doc, index, box, scale);
    // to the pixel after the end: a dash is thinner than one
    const [right, bottom] = [at.left + at.width, at.top + at.height];
    for (let y = Math.max(0, at.top); y <= Math.min(height - 1, bottom); y++)
      for (let x = Math.max(0, at.left); x <= Math.min(width - 1, right); x++)
        for (let i = 4 * (y * width + x), end = i + 3; i < end; i++)
          if (Math.abs(data[i]! - bare[i]!) >= VISIBLE) return false;
    return true;
  });
}
