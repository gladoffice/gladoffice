// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { compressDocument, downscaleRgba } from '@/engine/pdfium/compress';
import { createImageObject, generateContent, insertObject } from '@/engine/pdfium/objects';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';

async function withBigImage(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  const size = 1200;
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    rgba[i * 4] = 200;
    rgba[i * 4 + 1] = (i % size) & 255;
    rgba[i * 4 + 2] = 50;
    rgba[i * 4 + 3] = 255;
  }
  // Drawn at 144 pt: 1200 px / 2 in = 600 dpi.
  const obj = createImageObject(doc, 0, { rgba, width: size, height: size }, 100, 300, 144, 144);
  insertObject(doc, 0, obj);
  generateContent(doc, 0);
  const bytes = doc.save();
  doc.dispose();
  return bytes;
}

describe('compress', () => {
  it('box-filters pixels', () => {
    const src = new Uint8Array([
      0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255,
    ]);
    const out = downscaleRgba(src, 2, 2, 1, 1);
    expect(Array.from(out)).toEqual([127, 127, 127, 255]);
  });

  it('resamples oversized images and shrinks the file', async () => {
    const original = await withBigImage();
    const doc = await PdfDocument.open(original);
    const report = await compressDocument(doc, { maxDpi: 150, removeMetadata: true });
    expect(report).toEqual({ imagesSeen: 1, imagesResampled: 1 });
    const saved = doc.save();
    doc.dispose();
    expect(saved.length).toBeLessThan(original.length / 4);
    const re = await PdfDocument.open(saved);
    const bmp = renderPage(re, 0, { scale: 1 });
    const i = ((842 - 372) * bmp.width + 172) * 4; // inside the image
    expect(bmp.data[i]).toBeGreaterThan(150);
    expect(bmp.data[i + 2]).toBeLessThan(100);
    re.dispose();
  });

  it('leaves low-resolution images alone', async () => {
    const original = await withBigImage();
    const doc = await PdfDocument.open(original);
    const report = await compressDocument(doc, { maxDpi: 1200 });
    expect(report.imagesResampled).toBe(0);
    doc.dispose();
  });
});
