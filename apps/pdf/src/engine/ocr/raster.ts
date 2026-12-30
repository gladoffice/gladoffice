// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument, Rotation } from '../pdfium/document';
import { renderPage } from '../pdfium/render';
import { encodeRgbaAsPng } from '../text/util/externalImageEdit';
import { inkBands } from '@gladoffice/ocr/bands';
import { downscaleRgba } from '../pdfium/downscale';
import type { OcrRaster } from '@gladoffice/ocr';

export type { OcrRaster };

/** The drawing scale of a page of `width` × `height` points. */
export function ocrScale(width: number, height: number, dpi: number): number {
  // A poster-size input must not allocate gigabytes at 300 dpi.
  return Math.min(dpi / 72, Math.sqrt(32_000_000 / (width * height)));
}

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
  return {
    bands: inkBands(bmp, scale, downscaleRgba),
    png: await encodePng(bmp.data, bmp.width, bmp.height),
    width: bmp.width,
    height: bmp.height,
  };
}

// Chromium's encoder is faster than ours on a 300 dpi page (desktop-electron.md, Owner
// decisions 9); Node (the CLI) has no OffscreenCanvas.
async function encodePng(rgba: Uint8ClampedArray<ArrayBuffer>, width: number, height: number) {
  if (typeof OffscreenCanvas === 'undefined') return encodeRgbaAsPng({ rgba, width, height });
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.putImageData(new ImageData(rgba, width, height), 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}
