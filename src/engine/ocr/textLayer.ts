/** Invisible text objects placed over recognised words (searchable, selectable, not drawn). */
import type { PdfDocument } from '../pdfium/document';
import { deviceToPage } from '../pdfium/coords';
import { createTextObject, generateContent, insertObject, objectBounds } from '../pdfium/objects';
import type { OcrWord } from './worker';

const TEXT_RENDER_MODE_INVISIBLE = 3;

/**
 * Matrix mapping "displayed page space" (origin bottom-left, points, y up) to
 * PDF user space, derived from PDFium's own device→page mapping so /Rotate
 * and the crop box are honoured.
 */
function displayToPageMatrix(doc: PdfDocument, pageIndex: number): [number, number, number, number, number, number] {
  const info = doc.pageInfo(pageIndex);
  const H = info.height;
  const k = 1000;
  const p0 = deviceToPage(doc, pageIndex, 0, 0, 1);
  const p1 = deviceToPage(doc, pageIndex, k, 0, 1);
  const p2 = deviceToPage(doc, pageIndex, 0, k, 1);
  const a = (p1.x - p0.x) / k;
  const b = (p1.y - p0.y) / k;
  const c = (p2.x - p0.x) / k;
  const d = (p2.y - p0.y) / k;
  // device (dx, dy) = (x, H - y)  →  page = M · device
  return [a, b, -c, -d, p0.x + c * H, p0.y + d * H];
}

export type ImageRotation = 0 | 1 | 2 | 3;

/**
 * Matrix from "image space" (the recognised bitmap in points, origin
 * bottom-left, y up) to displayed page space, when the bitmap was rendered
 * with an extra quarter-turn rotation `r` (clockwise, PDFium convention).
 */
function imageToDisplayMatrix(r: ImageRotation, W: number, H: number): [number, number, number, number, number, number] {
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

/**
 * Add invisible text for `words` recognised on a rendering of the page
 * (optionally rendered with an extra rotation). Returns the number of words placed.
 */
export function addInvisibleText(doc: PdfDocument, pageIndex: number, words: OcrWord[], image: { width: number; height: number; rotation?: ImageRotation }, minConfidence = 0): number {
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
    const obj = createTextObject(doc, w.text, { font: 'Helvetica', size, color: { r: 0, g: 0, b: 0, a: 255 } }, { x: 0, y: 0, anchor: 'left' });
    if (!obj) continue;
    const bounds = objectBounds(doc, obj);
    const natural = bounds.right - bounds.left;
    if (natural <= 0.01) {
      m.FPDFPageObj_Destroy(obj);
      continue;
    }
    const scaleX = width / natural;
    // Fit the ink box to the word box (displayed space), then map to page space.
    m.FPDFPageObj_Transform(obj, scaleX, 0, 0, 1, left - bounds.left * scaleX, bottom - bounds.bottom);
    if (r) m.FPDFPageObj_Transform(obj, ra, rb, rc, rd, re, rf);
    m.FPDFPageObj_Transform(obj, a, b, c, d, e, f);
    m.FPDFTextObj_SetTextRenderMode(obj, TEXT_RENDER_MODE_INVISIBLE);
    insertObject(doc, pageIndex, obj);
    placed++;
  }
  if (placed) generateContent(doc, pageIndex);
  return placed;
}
