// SPDX-License-Identifier: Apache-2.0
/**
 * The image objects of a page, without the editor's text session: the same walk as the
 * editor's reader (PdfiumTextReader, walkObjects) — depth first, into Form XObjects up to
 * four levels — so imageIndex is the index the editor's image tools take.
 */
import type { PdfDocument } from './document';
import type { Rect } from './links';
import { readF32, readI32, withAlloc } from './memory';

const IMAGE = 3;
const FORM = 5;
const MAX_DEPTH = 4;

type Matrix = [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

interface PageImage {
  imageIndex: number;
  /** PDF points on the page, origin bottom-left. */
  rect: Rect;
  pixels: { width: number; height: number } | null;
  /** Inside a Form XObject. */
  nested: boolean;
}

/** `outer ∘ inner`: inner applied first. */
const compose = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [
  a * g + c * h,
  b * g + d * h,
  a * i + c * j,
  b * i + d * j,
  a * k + c * l + e,
  b * k + d * l + f,
];

/**
 * The page box of an image: its own matrix (which maps the unit square) composed onto the
 * forms' around it, as the editor keeps it. Null where the editor's reader skips the image
 * (PDFium gives it no bounds).
 */
function bounds(doc: PdfDocument, object: number, transform: Matrix): Rect | null {
  return withAlloc(doc.m, 16, (p) => {
    if (!doc.m.FPDFPageObj_GetBounds(object, p, p + 4, p + 8, p + 12)) return null;
    const [a, b, c, d, e, f] = compose(transform, matrix(doc, object));
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      xs.push(a * x + c * y + e);
      ys.push(b * x + d * y + f);
    }
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      left: round(Math.min(...xs)),
      bottom: round(Math.min(...ys)),
      right: round(Math.max(...xs)),
      top: round(Math.max(...ys)),
    };
  });
}

const matrix = (doc: PdfDocument, object: number): Matrix =>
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
