// SPDX-License-Identifier: Apache-2.0
/** Invisible text objects placed over recognised words (searchable, selectable, not drawn). */
import type { PdfDocument } from '../pdfium/document';
import { displayToPageMatrix } from '../pdfium/coords';
import {
  createTextObjects,
  generateContent,
  insertObject,
  isLatin1,
  objectsBounds,
} from '../pdfium/objects';
import { fallbackFontFor, fallbackSegments } from '../fonts/fallback';
import { glyphlessText } from './glyphless';
import type { OcrWord } from '@gladoffice/ocr';

const TEXT_RENDER_MODE_INVISIBLE = 3;

type ImageRotation = 0 | 1 | 2 | 3;

/**
 * Matrix from "image space" (the recognised bitmap in points, origin
 * bottom-left, y up) to displayed page space, when the bitmap was rendered
 * with an extra quarter-turn rotation `r` (clockwise, PDFium convention).
 */
function imageToDisplayMatrix(
  r: ImageRotation,
  W: number,
  H: number,
): [number, number, number, number, number, number] {
  switch (r) {
    case 1:
      return [0, 1, -1, 0, W, 0];
    case 2:
      return [-1, 0, 0, -1, W, H];
    case 3:
      return [0, -1, 1, 0, 0, H];
    default:
      return [1, 0, 0, 1, 0, 0];
  }
}

const hasFont = (text: string) =>
  isLatin1(text) ||
  fallbackSegments(text).every((part) => isLatin1(part) || !!fallbackFontFor(part));

/** The objects of one word before it is placed, and their box. */
function wordObjects(doc: PdfDocument, text: string, size: number) {
  if (!hasFont(text)) {
    const { obj, width } = glyphlessText(doc, text, size);
    return { objects: [obj], left: 0, right: width, bottom: 0 };
  }
  const objects = createTextObjects(
    doc,
    text,
    { font: 'Helvetica', size, color: { r: 0, g: 0, b: 0, a: 255 } },
    { x: 0, y: 0, anchor: 'left' },
  );
  return { objects, ...objectsBounds(doc, objects) };
}

/**
 * Add invisible text for `words` recognised on a rendering of the page
 * (optionally rendered with an extra rotation). Returns the number of words placed.
 */
export function addInvisibleText(
  doc: PdfDocument,
  pageIndex: number,
  words: Omit<OcrWord, 'block' | 'line'>[],
  image: { width: number; height: number; rotation?: ImageRotation },
  minConfidence = 0,
): number {
  const m = doc.m;
  const info = doc.pageInfo(pageIndex);
  const r = image.rotation ?? 0;
  // Size of the displayed page in the image's orientation.
  const imgW = r % 2 ? info.height : info.width;
  const imgH = r % 2 ? info.width : info.height;
  const sx = imgW / image.width;
  const sy = imgH / image.height;
  const [a, b, c, d, e, f] = displayToPageMatrix(doc, pageIndex);
  const [ra, rb, rc, rd, re, rf] = imageToDisplayMatrix(r, info.width, info.height);
  let placed = 0;
  for (const w of words) {
    if (w.confidence < minConfidence) continue;
    const left = w.x0 * sx;
    const width = (w.x1 - w.x0) * sx;
    const height = (w.y1 - w.y0) * sy;
    const bottom = imgH - w.y1 * sy;
    if (width <= 0.1 || height <= 0.1) continue;
    const size = Math.max(1, height);
    const { objects, ...bounds } = wordObjects(doc, w.text, size);
    if (!objects.length) continue;
    const natural = bounds.right - bounds.left;
    if (natural <= 0.01) {
      for (const obj of objects) m.FPDFPageObj_Destroy(obj);
      continue;
    }
    const scaleX = width / natural;
    // Fit the ink box to the word box (displayed space), then map to page space.
    for (const obj of objects) {
      m.FPDFPageObj_Transform(
        obj,
        scaleX,
        0,
        0,
        1,
        left - bounds.left * scaleX,
        bottom - bounds.bottom,
      );
      if (r) m.FPDFPageObj_Transform(obj, ra, rb, rc, rd, re, rf);
      m.FPDFPageObj_Transform(obj, a, b, c, d, e, f);
      m.FPDFTextObj_SetTextRenderMode(obj, TEXT_RENDER_MODE_INVISIBLE);
      insertObject(doc, pageIndex, obj);
    }
    placed++;
  }
  if (placed) generateContent(doc, pageIndex);
  return placed;
}
