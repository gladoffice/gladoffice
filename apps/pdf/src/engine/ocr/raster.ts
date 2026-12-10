// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument, Rotation } from '../pdfium/document';
import { renderPage } from '../pdfium/render';
import { encodeRgbaAsPng } from '../text/util/externalImageEdit';
import type { OcrRaster } from '@gladoffice/ocr';

export type { OcrRaster };

/** The drawing scale of a page of `width` × `height` points. */
export function ocrScale(width: number, height: number, dpi: number): number {
  // A poster-size input must not allocate gigabytes at 300 dpi.
  return Math.min(dpi / 72, Math.sqrt(32_000_000 / (width * height)));
}

/** The scale OCR draws `page` at; the desktop's native renderer uses it too. */
export function ocrPageScale(doc: PdfDocument, page: number, dpi: number): number {
  if (!Number.isFinite(dpi) || dpi < 36 || dpi > 1200)
    throw new Error('OCR resolution must be between 36 and 1200 dpi');
  const info = doc.pageInfo(page);
  return ocrScale(info.width, info.height, dpi);
}

export async function rasterizeForOcr(
  doc: PdfDocument,
  page: number,
  dpi: number,
  rotation: Rotation,
): Promise<OcrRaster> {
  const scale = ocrPageScale(doc, page, dpi);
  const bmp = renderPage(doc, page, { scale, rotation, annotations: false, forms: false });
  const png = await encodeRgbaAsPng({ rgba: bmp.data, width: bmp.width, height: bmp.height });
  return { png, width: bmp.width, height: bmp.height };
}
