// SPDX-License-Identifier: Apache-2.0
// OCR's page pictures (docs/spec/editors/pdf.md, OCR): Chromium's PNG encoder where the
// page has OffscreenCanvas, the own encoder elsewhere (Node, the CLI).
import { afterEach, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { renderPage } from '@/engine/pdfium/render';
import { ocrPageScale, rasterizeForOcr } from '@/engine/ocr/raster';
import { makeFixture } from './helpers/fixtures';

afterEach(() => vi.unstubAllGlobals());

it('OCR pages are encoded through convertToBlob as PNG', async () => {
  const drawn: { data: Uint8ClampedArray; width: number; height: number }[] = [];
  const convertToBlob = vi.fn(async () => new Blob([new Uint8Array([7, 8, 9])]));
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext() {
        return { putImageData: (image: (typeof drawn)[number]) => drawn.push(image) };
      }
      convertToBlob = convertToBlob;
    },
  );
  const doc = await PdfDocument.open(await makeFixture('text'));
  try {
    const raster = await rasterizeForOcr(doc, 0, 150, 0);
    const scale = ocrPageScale(doc, 0, 150);
    const page = renderPage(doc, 0, { scale, annotations: false, forms: false });
    expect(convertToBlob).toHaveBeenCalledWith({ type: 'image/png' });
    expect(raster).toEqual({
      bands: [],
      png: new Uint8Array([7, 8, 9]),
      width: page.width,
      height: page.height,
    });
    expect(drawn[0]!.width).toBe(page.width);
    expect(Buffer.from(drawn[0]!.data).equals(Buffer.from(page.data))).toBe(true);
  } finally {
    doc.dispose();
  }
});

it('without OffscreenCanvas OCR pages are still PNG', async () => {
  vi.stubGlobal('OffscreenCanvas', undefined);
  const doc = await PdfDocument.open(await makeFixture('text'));
  try {
    const raster = await rasterizeForOcr(doc, 0, 72, 0);
    expect(Array.from(raster.png.subarray(1, 4))).toEqual([0x50, 0x4e, 0x47]);
  } finally {
    doc.dispose();
  }
});
