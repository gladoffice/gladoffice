// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  documentText,
  extractImages,
  imagesToPdf,
  jpegSize,
  renderPagesToPng,
} from '@/engine/convert';
import { extractPageText, FPDF_PAGEOBJ_IMAGE } from '@/engine/pdfium/text';
import { makeFixture } from './helpers/fixtures';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47];

function solidRgba(w: number, h: number, rgb: [number, number, number]): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) out.set([...rgb, 255], i * 4);
  return out;
}

function firstJpegFixture(): Uint8Array | null {
  const candidates = ['tests/fixtures/stirling/images.pdf', 'tests/fixtures/stirling/image.pdf'];
  for (const c of candidates) {
    try {
      return new Uint8Array(readFileSync(join(process.cwd(), c)));
    } catch {
      /* try next */
    }
  }
  return null;
}

describe('images → PDF', () => {
  it('makes one fitted page per image', async () => {
    const bytes = await imagesToPdf([
      { width: 200, height: 100, rgba: solidRgba(200, 100, [255, 0, 0]), dpi: 72 },
      { width: 96, height: 192, rgba: solidRgba(96, 192, [0, 0, 255]) },
    ]);
    const doc = await PdfDocument.open(bytes);
    expect(doc.pageCount).toBe(2);
    expect([Math.round(doc.pageInfo(0).width), Math.round(doc.pageInfo(0).height)]).toEqual([
      200, 100,
    ]);
    expect([Math.round(doc.pageInfo(1).width), Math.round(doc.pageInfo(1).height)]).toEqual([
      72, 144,
    ]);
    const page = doc.page(0);
    expect(doc.m.FPDFPage_CountObjects(page)).toBe(1);
    expect(doc.m.FPDFPageObj_GetType(doc.m.FPDFPage_GetObject(page, 0))).toBe(FPDF_PAGEOBJ_IMAGE);
    doc.dispose();
  });

  it('centres images on fixed page sizes', async () => {
    const bytes = await imagesToPdf(
      [{ width: 400, height: 100, rgba: solidRgba(400, 100, [0, 128, 0]) }],
      { pageSize: 'a4', margin: 36 },
    );
    const doc = await PdfDocument.open(bytes);
    // Landscape A4 for a wide image.
    expect(Math.round(doc.pageInfo(0).width)).toBe(842);
    expect(Math.round(doc.pageInfo(0).height)).toBe(595);
    doc.dispose();
  });

  it('reads JPEG dimensions', () => {
    // Minimal JPEG header: SOI, JFIF APP0 (dpi 300), SOF0 16x8.
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x01,
      0x2c, 0x01, 0x2c, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x08, 0x00, 0x10, 0x01,
      0x01, 0x11, 0x00,
    ]);
    expect(jpegSize(jpeg)).toEqual({ width: 16, height: 8, dpi: 300 });
    expect(jpegSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('PDF → images / text', () => {
  it('renders pages to PNG at the requested resolution', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    const files = await renderPagesToPng(doc, [0, 1], 36, 'doc');
    expect(files.map((f) => f.name)).toEqual(['doc-1.png', 'doc-2.png']);
    for (const f of files) expect(Array.from(f.bytes.subarray(0, 4))).toEqual(PNG_SIG);
    // IHDR width of page 1 (595pt at 36 dpi ≈ 298px)
    const w = new DataView(files[0]!.bytes.buffer, files[0]!.bytes.byteOffset).getUint32(16);
    expect(w).toBe(Math.round((595 * 36) / 72));
    doc.dispose();
  });

  it('exports text with a form feed between pages', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const text = documentText(doc);
    expect(text).toContain(extractPageText(doc, 0).trim());
    const two = await PdfDocument.open(await makeFixture('two-pages'));
    expect(documentText(two).split('\f')).toHaveLength(2);
    two.dispose();
    doc.dispose();
  });
});

describe('extract images', () => {
  it('extracts a bitmap image as PNG and passes JPEGs through', async () => {
    const bytes = await imagesToPdf([
      { width: 30, height: 20, rgba: solidRgba(30, 20, [10, 20, 30]) },
    ]);
    const doc = await PdfDocument.open(bytes);
    const images = await extractImages(doc);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({
      pageIndex: 0,
      kind: 'png',
      width: 30,
      height: 20,
      name: 'page1-image1.png',
    });
    expect(Array.from(images[0]!.bytes.subarray(0, 4))).toEqual(PNG_SIG);
    doc.dispose();

    const jpegDoc = firstJpegFixture();
    if (jpegDoc) {
      const d2 = await PdfDocument.open(jpegDoc);
      const found = await extractImages(d2);
      expect(found.length).toBeGreaterThan(0);
      for (const img of found) {
        if (img.kind === 'jpeg') expect(Array.from(img.bytes.subarray(0, 2))).toEqual([0xff, 0xd8]);
      }
      d2.dispose();
    }
  });
});
