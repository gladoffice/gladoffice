// SPDX-License-Identifier: Apache-2.0
/**
 * The image objects of a page, without the editor's text session: the same walk as the
 * editor's reader (PdfiumTextReader, walkObjects) — depth first, into Form XObjects up to
 * four levels — so imageIndex is the index the editor's image tools take.
 */
import { boundsOf } from './annots';
import type { PdfDocument } from './document';
import type { Rect } from './links';
import { readF32, readI32, withAlloc } from './memory';

const IMAGE = 3;
const FORM = 5;
const MAX_DEPTH = 4;

export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

interface PageImage {
  object: number;
  imageIndex: number;
  /** PDF points on the page, origin bottom-left. */
  rect: Rect;
  pixels: { width: number; height: number } | null;
  /** Inside a Form XObject. */
  nested: boolean;
}

/** `outer ∘ inner`: inner applied first. */
export const compose = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [
  a * g + c * h,
  b * g + d * h,
  a * i + c * j,
  b * i + d * j,
  a * k + c * l + e,
  b * k + d * l + f,
];

/** The box around `box` once it is placed by the matrix. */
export function placed([a, b, c, d, e, f]: Matrix, { left, bottom, right, top }: Rect): Rect {
  const at = (x: number, y: number) => ({ x: a * x + c * y + e, y: b * x + d * y + f });
  return boundsOf([at(left, bottom), at(right, bottom), at(left, top), at(right, top)]);
}

/**
 * The page box of an image: its own matrix (which maps the unit square) composed onto the
 * forms' around it, as the editor keeps it. Null where the editor's reader skips the image
 * (PDFium gives it no bounds).
 */
function bounds(doc: PdfDocument, object: number, transform: Matrix): Rect | null {
  return withAlloc(doc.m, 16, (p) => {
    if (!doc.m.FPDFPageObj_GetBounds(object, p, p + 4, p + 8, p + 12)) return null;
    const unit = { left: 0, bottom: 0, right: 1, top: 1 };
    const box = placed(compose(transform, matrix(doc, object)), unit);
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      left: round(box.left),
      bottom: round(box.bottom),
      right: round(box.right),
      top: round(box.top),
    };
  });
}

export const matrix = (doc: PdfDocument, object: number): Matrix =>
  withAlloc(doc.m, 24, (p) =>
    doc.m.FPDFPageObj_GetMatrix(object, p)
      ? ([0, 4, 8, 12, 16, 20].map((at) => readF32(doc.m, p + at)) as Matrix)
      : IDENTITY,
  );

const pixelSize = (doc: PdfDocument, object: number) =>
  withAlloc(doc.m, 8, (p) =>
    doc.m.FPDFImageObj_GetImagePixelSize(object, p, p + 4)
      ? { width: readI32(doc.m, p), height: readI32(doc.m, p + 4) }
      : null,
  );

export function readPageImages(doc: PdfDocument, pageIndex: number): PageImage[] {
  const m = doc.m;
  const out: PageImage[] = [];
  const walk = (objects: number[], depth: number, transform: Matrix) => {
    for (const object of objects) {
      if (!object) continue;
      const type = m.FPDFPageObj_GetType(object);
      if (type === IMAGE) {
        const rect = bounds(doc, object, transform);
        if (rect)
          out.push({
            object,
            imageIndex: out.length,
            rect,
            pixels: pixelSize(doc, object),
            nested: depth > 0,
          });
      } else if (type === FORM && depth < MAX_DEPTH) {
        const count = m.FPDFFormObj_CountObjects(object);
        if (count > 0)
          walk(
            Array.from({ length: count }, (_, i) => m.FPDFFormObj_GetObject(object, i)),
            depth + 1,
            compose(transform, matrix(doc, object)),
          );
      }
    }
  };
  const page = doc.page(pageIndex);
  walk(
    Array.from({ length: m.FPDFPage_CountObjects(page) }, (_, i) => m.FPDFPage_GetObject(page, i)),
    0,
    IDENTITY,
  );
  return out;
}
