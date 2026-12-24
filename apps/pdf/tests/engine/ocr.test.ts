// SPDX-License-Identifier: Apache-2.0
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { ocrPages, pageHasText } from '@/engine/ocr';
import { rasterizePage } from '@/engine/pdfium/redact';
import { rotatePages } from '@/engine/pdfium/pages';
import { extractPageText } from '@/engine/pdfium/text';
import { searchPage } from '@/engine/pdfium/textsel';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';

const assets = { langPath: join(process.cwd(), 'assets', 'tessdata'), cacheMethod: 'none' };

function darkPixels(doc: PdfDocument, page: number): number {
  const bmp = renderPage(doc, page, { scale: 0.5, annotations: false });
  let n = 0;
  for (let i = 0; i < bmp.data.length; i += 4) if (bmp.data[i]! < 128) n++;
  return n;
}

describe('OCR', () => {
  it('adds a searchable, invisible text layer to a scanned page', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const original = searchPage(doc, 0, 'Hello')[0]!.rects[0]!;
    await rasterizePage(doc, 0, 200);
    expect(pageHasText(doc, 0)).toBe(false);
    const before = darkPixels(doc, 0);
    const result = await ocrPages(doc, [0], { assets, dpi: 200 });
    expect(result.pagesProcessed).toBe(1);
    expect(result.words).toBeGreaterThan(0);
    const text = extractPageText(doc, 0);
    expect(text).toContain('Hello');
    // The recognised word sits where the original was, and nothing visible changed.
    const hit = searchPage(doc, 0, 'Hello')[0]!.rects[0]!;
    expect(Math.abs(hit.left - original.left)).toBeLessThan(6);
    expect(Math.abs(hit.bottom - original.bottom)).toBeLessThan(12);
    expect(Math.abs(darkPixels(doc, 0) - before)).toBeLessThan(20);
    // Survives a save.
    const re = await PdfDocument.open(doc.save());
    expect(extractPageText(re, 0)).toContain('Hello');
    re.dispose();
    doc.dispose();
  }, 120_000);

  it('skips pages that already have text and handles rotated pages', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const skipped = await ocrPages(doc, [0], { assets });
    expect(skipped).toEqual({ pagesProcessed: 0, pagesSkipped: 1, pagesFailed: 0, words: 0 });
    await rasterizePage(doc, 0, 200);
    rotatePages(doc, [0], 1);
    const result = await ocrPages(doc, [0], { assets, dpi: 200 });
    expect(result.pagesProcessed).toBe(1);
    expect(extractPageText(doc, 0)).toContain('Hello');
    doc.dispose();
  }, 120_000);
});
