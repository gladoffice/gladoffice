// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { createMirror } from '@/engine/pdfium/mirror';
import { pdfiumSource } from '@/engine/pdfium/module';
import { renderPage, type RenderedBitmap } from '@/engine/pdfium/render';
import { searchPage, type SearchHit } from '@/engine/pdfium/textsel';
import type { OcrRaster } from '@/engine/ocr/raster';
import { makeFixture } from './helpers/fixtures';

describe('PDFium mirror', () => {
  it('the PDFium mirror renders, searches and rasterizes a copy opened from bytes', async () => {
    const bytes = await makeFixture('text');
    const doc = await PdfDocument.open(bytes);
    const mirror = createMirror();
    try {
      await mirror.handle({
        type: 'open',
        slot: 'view',
        bytes: bytes.slice(),
        source: pdfiumSource(),
      });

      const drawn = await mirror.handle({ type: 'render', slot: 'view', page: 0, scale: 0.5 });
      const bitmap = drawn.value as RenderedBitmap;
      const here = renderPage(doc, 0, { scale: 0.5 });
      expect([bitmap.width, bitmap.height]).toEqual([here.width, here.height]);
      expect(Buffer.from(bitmap.data).equals(Buffer.from(here.data))).toBe(true);
      // the bitmap moves to the page instead of being copied
      expect(drawn.transfer).toEqual([bitmap.data.buffer]);

      const found = await mirror.handle({
        type: 'search',
        slot: 'view',
        page: 0,
        query: 'one true',
        options: {},
      });
      expect(found.value as SearchHit[]).toEqual(searchPage(doc, 0, 'one true'));

      const raster = (
        await mirror.handle({ type: 'ocrRaster', slot: 'view', page: 0, dpi: 72, rotation: 0 })
      ).value as OcrRaster;
      expect([raster.width, raster.height]).toEqual([595, 842]);
      expect([...raster.png.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);

      // a second slot is its own document; closing one leaves the other
      await mirror.handle({
        type: 'open',
        slot: 'ocr',
        bytes: await makeFixture('blank'),
        source: pdfiumSource(),
      });
      expect(
        (await mirror.handle({ type: 'search', slot: 'ocr', page: 0, query: 'one', options: {} }))
          .value,
      ).toEqual([]);
      await mirror.handle({ type: 'close', slot: 'view' });
      await expect(
        mirror.handle({ type: 'render', slot: 'view', page: 0, scale: 0.5 }),
      ).rejects.toThrow(/No document/);
      await expect(
        mirror.handle({ type: 'render', slot: 'ocr', page: 0, scale: 0.1 }),
      ).resolves.toBeTruthy();
    } finally {
      mirror.dispose();
      doc.dispose();
    }
  });
});
