// SPDX-License-Identifier: Apache-2.0
import { ocrScale } from '../ocr/raster';
import { rectToDevice } from './coords';
import type { PdfDocument } from './document';
import { renderPage } from './render';
import { FPDF_PAGEOBJ_TEXT, objectsOf, readLetters, withParts, type Letter } from './text';

/** Two colours that differ by less, of 255, look the same. */
const VISIBLE = 8;

/**
 * Tells whether marks on some letters of a page may miss what is printed: one of them is unseen,
 * as the page drawn without its text looks the same there, or any letter of the page is so over
 * print, where that page is not of one colour (docs/spec/editors/pdf.md, What redaction and
 * Remove metadata take out).
 */
export function printCheck(doc: PdfDocument, index: number, letters: Letter[]) {
  const info = doc.pageInfo(index);
  const scale = ocrScale(info.width, info.height, 144);
  const draw = () => renderPage(doc, index, { scale, annotations: false, forms: false });
  const texts = withParts(doc, objectsOf(doc, doc.page(index))).filter(
    (object) => doc.m.FPDFPageObj_GetType(object) === FPDF_PAGEOBJ_TEXT,
  );
  const showText = (on: boolean) =>
    texts.forEach((object) => doc.m.FPDFPageObj_SetIsActive(object, on));
  const { data, width, height } = draw();
  let bare = data;
  showText(false);
  try {
    bare = draw().data;
  } finally {
    showText(true);
  }
  /** '' for a letter that is seen, or that has no pixel on the page. */
  const unseen = ({ text, drawn, box }: Letter): '' | 'over print' | 'over nothing' => {
    // spaces and control characters print nothing
    if (text.trim() <= ' ' || !box) return '';
    const at = rectToDevice(doc, index, box, scale);
    const [left, top] = [Math.max(0, at.left), Math.max(0, at.top)];
    let how: ReturnType<typeof unseen> = '';
    // to the pixel after the end: a dash is thinner than one
    for (let y = top; y <= Math.min(height - 1, at.top + at.height); y++)
      for (let x = left; x <= Math.min(width - 1, at.left + at.width); x++)
        for (let c = 0; c < 3; c++) {
          const colour = bare[4 * (y * width + x) + c]!;
          if (drawn && Math.abs(data[4 * (y * width + x) + c]! - colour) >= VISIBLE) return '';
          const first = bare[4 * (top * width + left) + c]!;
          how = Math.abs(first - colour) >= VISIBLE ? 'over print' : how || 'over nothing';
        }
    return how;
  };
  const scan = letters.some((letter) => unseen(letter) === 'over print');
  return (own: Letter[]): boolean => scan || own.some(unseen);
}

/** Whether a page has recognized text over its print. */
export function isScan(doc: PdfDocument, index: number): boolean {
  const letters = readLetters(doc, index);
  return letters.length > 0 && printCheck(doc, index, letters)([]);
}
