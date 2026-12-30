// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Geometry adapted from legacy-web-v0:apps/pdf/src/main/save-pdf.ts.
import { PdfError } from '../errors';
import type { PdfDocument } from '../pdfium/document';
import { getPageBoxes } from '../pdfium/pages';
import { withAlloc, writeF32 } from '../pdfium/memory';
import { pageObject } from './page-labels';
import { scaleAnnotationGeometry } from './page-tools-annotations';

export interface PaperSize {
  width: number;
  height: number;
}

/** Fit each complete media box to the chosen displayed paper size without rasterizing it. */
export function scalePagesToPaper(doc: PdfDocument, target: PaperSize): void {
  if (![target.width, target.height].every((n) => Number.isFinite(n) && n > 0 && n <= 14400))
    throw new PdfError('INVALID_ARGUMENT', 'Paper dimensions must be between 0 and 14400 points');
  const plans = doc.allPageInfos().map((info) => {
    const { media } = getPageBoxes(doc, info.index);
    const width = media.right - media.left;
    const height = media.top - media.bottom;
    if (!(width > 0 && height > 0)) throw new PdfError('INVALID_ARGUMENT', 'Invalid page box');
    const tw = info.rotation % 2 ? target.height : target.width;
    const th = info.rotation % 2 ? target.width : target.height;
    const scale = Math.min(tw / width, th / height);
    return {
      index: info.index,
      scale,
      width: tw,
      height: th,
      left: media.left * scale - (tw - width * scale) / 2,
      bottom: media.bottom * scale - (th - height * scale) / 2,
    };
  });
  for (const plan of plans) {
    const { m } = doc;
    const page = doc.page(plan.index);
    if (m.FPDFPage_CountObjects(page) > 0) {
      withAlloc(m, 24, (matrix) => {
        [plan.scale, 0, 0, plan.scale, 0, 0].forEach((value, i) =>
          writeF32(m, matrix + i * 4, value),
        );
        if (!m.FPDFPage_TransFormWithClip(page, matrix, 0))
          throw new PdfError('INTERNAL', 'Cannot scale the page content');
      });
    }
    scaleAnnotationGeometry(doc, page, plan.scale);
    const scales = (doc.scrub.scales ??= new Map());
    const num = pageObject(doc, plan.index);
    scales.set(num, (scales.get(num) ?? 1) * plan.scale);
    m.FPDFPage_SetMediaBox(
      page,
      plan.left,
      plan.bottom,
      plan.left + plan.width,
      plan.bottom + plan.height,
    );
    m.FPDFPage_SetCropBox(
      page,
      plan.left,
      plan.bottom,
      plan.left + plan.width,
      plan.bottom + plan.height,
    );
    doc.releasePage(plan.index);
    doc.invalidatePageInfo(plan.index);
  }
}
