// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument, Rotation } from '../pdfium/document';
import { renderPage } from '../pdfium/render';
import { encodeRgbaAsPng } from '../text/util/externalImageEdit';
import type { OcrRaster } from '@gladoffice/ocr';

export type { OcrRaster };

/** The scale OCR draws a page at; the desktop's native renderer uses it too. */
export function ocrScale(doc: PdfDocument, page: number, dpi: number): number {
  if (!Number.isFinite(dpi) || dpi < 36 || dpi > 1200)
    throw new Error('OCR resolution must be between 36 and 1200 dpi');
  const info = doc.pageInfo(page);
  // A poster-size input must not allocate gigabytes at 300 dpi.
  return Math.min(dpi / 72, Math.sqrt(32_000_000 / (info.width * info.height)));
}

export async function rasterizeForOcr(
  doc: PdfDocument,
  page: number,
  dpi: number,
  rotation: Rotation,
): Promise<OcrRaster> {
  const scale = ocrScale(doc, page, dpi);
  const bmp = renderPage(doc, page, { scale, rotation, annotations: false, forms: false });
  const png = await encodeRgbaAsPng({ rgba: bmp.data, width: bmp.width, height: bmp.height });
  return { png, width: bmp.width, height: bmp.height };
}
